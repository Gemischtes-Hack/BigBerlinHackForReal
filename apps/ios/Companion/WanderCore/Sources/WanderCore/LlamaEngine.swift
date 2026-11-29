import Foundation
import llama

// Runs the companion GGUF with llama.cpp (Metal on the phone). The system
// prompt is prefilled once at load; its state is restored for every sentence,
// so only the sentence itself is prefilled per question. Output is held to the
// command grammar, greedy.

public struct Generation: Sendable {
    public var text: String
    public var tokens: Int
    /** sentence into the model until the first token is picked */
    public var firstTokenMs: Double
    public var prefillTokens: Int
    public var totalMs: Double
}

public enum EngineError: Error, LocalizedError {
    case load(String)
    public var errorDescription: String? { if case .load(let s) = self { return s }; return nil }
}

private let MARKER = "QQSATZQQ"

private func ms(since t: UInt64) -> Double { Double(DispatchTime.now().uptimeNanoseconds - t) / 1e6 }

public final class LlamaEngine: @unchecked Sendable {
    public let name: String
    public private(set) var loadMs: Double = 0
    public private(set) var warmupMs: Double = 0
    public let prefixTokens: Int
    private let model: OpaquePointer
    private let ctx: OpaquePointer
    private let vocab: OpaquePointer
    private let grammar: UnsafeMutablePointer<llama_sampler>
    /** GBNF sampler instead of the constrained loop */
    public var useGrammar = false
    private var pieces: [llama_token: [UInt8]] = [:]
    private let batch: OpaquePointer
    private let tail: String
    private var prefixState: [UInt8] = []
    private let lock = NSLock()
    private let nVocab: Int

    public init(path: String, systemPrompt: String, grammar: String, nCtx: UInt32 = 2048) throws {
        let t0 = DispatchTime.now().uptimeNanoseconds
        llama_backend_init()
        var mp = llama_model_default_params()
        mp.n_gpu_layers = 99
        guard let model = llama_model_load_from_file(path, mp) else { throw EngineError.load("Modell lässt sich nicht laden: \(path)") }
        var cp = llama_context_default_params()
        cp.n_ctx = nCtx
        cp.n_batch = 1024
        cp.n_ubatch = 512
        let threads = Int32(max(1, min(4, ProcessInfo.processInfo.activeProcessorCount - 2)))
        cp.n_threads = threads
        cp.n_threads_batch = threads
        guard let ctx = llama_init_from_model(model, cp) else { throw EngineError.load("Kontext lässt sich nicht anlegen") }
        guard let vocab = llama_model_get_vocab(model) else { throw EngineError.load("Kein Vokabular") }
        self.model = model
        self.ctx = ctx
        self.vocab = vocab
        self.name = URL(fileURLWithPath: path).deletingPathExtension().lastPathComponent

        guard let g = llama_sampler_init_grammar(vocab, grammar, "root") else { throw EngineError.load("Grammatik ungültig") }
        self.grammar = g
        self.nVocab = Int(llama_vocab_n_tokens(vocab))
        guard let b = llama_batch_ext_init(ctx) else { throw EngineError.load("Batch lässt sich nicht anlegen") }
        self.batch = b

        let (prefix, tail) = try Self.splitPrompt(model: model, system: systemPrompt)
        self.tail = tail
        let toks = Self.tokenize(vocab, prefix, special: true)
        self.prefixTokens = toks.count
        try decode(toks, from: 0, logitsLast: false)
        let size = llama_state_seq_get_size(ctx, 0)
        prefixState = [UInt8](repeating: 0, count: size)
        _ = prefixState.withUnsafeMutableBufferPointer { llama_state_seq_get_data(ctx, $0.baseAddress, size, 0) }
        loadMs = ms(since: t0)
        // first run compiles the Metal kernels; do it now, not on the first question
        let w0 = DispatchTime.now().uptimeNanoseconds
        _ = try generate("Wie weit ist es noch?")
        warmupMs = ms(since: w0)
    }

    deinit {
        llama_batch_ext_free(batch)
        llama_sampler_free(grammar)
        llama_free(ctx)
        llama_model_free(model)
    }

    /** Formats the chat once with a marker in place of the sentence and cuts there. */
    static func splitPrompt(model: OpaquePointer, system: String) throws -> (String, String) {
        let tmpl = llama_model_chat_template(model, nil)
        var out: String?
        system.withCString { sys in
            "system".withCString { rs in
                "user".withCString { ru in
                    MARKER.withCString { mk in
                        var msgs = [llama_chat_message(role: rs, content: sys), llama_chat_message(role: ru, content: mk)]
                        var buf = [CChar](repeating: 0, count: (system.utf8.count + 256) * 2)
                        var n = llama_chat_apply_template(tmpl, &msgs, 2, true, &buf, Int32(buf.count))
                        if n > buf.count {
                            buf = [CChar](repeating: 0, count: Int(n) + 1)
                            n = llama_chat_apply_template(tmpl, &msgs, 2, true, &buf, Int32(buf.count))
                        }
                        if n > 0 { out = String(decoding: buf.prefix(Int(n)).map { UInt8(bitPattern: $0) }, as: UTF8.self) }
                    }
                }
            }
        }
        // ChatML when the template is not one llama.cpp knows
        let full = out ?? "<|im_start|>system\n\(system)<|im_end|>\n<|im_start|>user\n\(MARKER)<|im_end|>\n<|im_start|>assistant\n"
        guard let r = full.range(of: MARKER) else { throw EngineError.load("Chat-Vorlage ohne Platz für den Satz") }
        return (String(full[..<r.lowerBound]), String(full[r.upperBound...]))
    }

    static func tokenize(_ vocab: OpaquePointer, _ text: String, special: Bool) -> [llama_token] {
        let n = Int32(text.utf8.count) + 8
        var toks = [llama_token](repeating: 0, count: Int(n))
        let k = llama_tokenize(vocab, text, Int32(text.utf8.count), &toks, n, special, true)
        return Array(toks.prefix(Int(max(0, k))))
    }

    private func piece(_ t: llama_token) -> [UInt8] {
        var buf = [CChar](repeating: 0, count: 64)
        let n = llama_token_to_piece(vocab, t, &buf, 64, 0, false)
        return n > 0 ? buf.prefix(Int(n)).map { UInt8(bitPattern: $0) } : []
    }

    /** Decodes tokens at positions from...; returns the batch index of the last one. */
    @discardableResult
    private func decode(_ toks: [llama_token], from: Int, logitsLast: Bool) throws -> Int32 {
        let chunk = Int(llama_n_batch(ctx))
        var pos = from
        var lastIdx: Int32 = -1
        var start = 0
        while start < toks.count {
            let end = min(toks.count, start + chunk)
            llama_batch_ext_clear(batch)
            for k in start..<end {
                let idx = llama_batch_ext_add_token(batch, 0, toks[k])
                var p = llama_pos(pos)
                _ = llama_batch_ext_set_pos(batch, idx, &p)
                if k == toks.count - 1 && logitsLast {
                    _ = llama_batch_ext_set_output_logits(batch, idx, true)
                    lastIdx = idx
                }
                pos += 1
            }
            let rc = llama_process(ctx, LLAMA_PROCESS_TYPE_DECODE, batch)
            if rc != 0 { throw EngineError.load("decode \(rc)") }
            start = end
        }
        return lastIdx
    }

    /** The k most likely next tokens, best first. */
    private func top(_ idx: Int32, _ k: Int) -> [llama_token_data] {
        let logits = llama_get_logits_ith(ctx, idx)!
        var top = [llama_token_data]()
        top.reserveCapacity(k + 1)
        var floor = -Float.infinity
        for i in 0..<nVocab where top.count < k || logits[i] > floor {
            let d = llama_token_data(id: llama_token(i), logit: logits[i], p: 0)
            top.insert(d, at: top.firstIndex { $0.logit < d.logit } ?? top.count)
            if top.count > k { top.removeLast() }
            if top.count == k { floor = top[k - 1].logit }
        }
        return top
    }

    /**
     Greedy under the GBNF grammar. The grammar only looks at the 64 most
     likely tokens: if one of them is allowed, the best allowed one is among
     them, so this picks exactly what a full pass would.
     */
    private func pickGrammar(_ idx: Int32) -> llama_token {
        var cands = top(idx, 64)
        if let t = bestAllowed(&cands) { return t }
        let logits = llama_get_logits_ith(ctx, idx)!
        var all = (0..<nVocab).map { llama_token_data(id: llama_token($0), logit: logits[$0], p: 0) }
        return bestAllowed(&all) ?? llama_vocab_eos(vocab)
    }

    private func bestAllowed(_ cands: inout [llama_token_data]) -> llama_token? {
        cands.withUnsafeMutableBufferPointer { buf -> llama_token? in
            var arr = llama_token_data_array(data: buf.baseAddress, size: buf.count, selected: -1, sorted: false)
            llama_sampler_apply(grammar, &arr)
            var best: llama_token_data?
            for i in 0..<arr.size where arr.data[i].logit > -Float.infinity {
                if best == nil || arr.data[i].logit > best!.logit { best = arr.data[i] }
            }
            return best?.id
        }
    }

    private func cachedPiece(_ t: llama_token) -> [UInt8] {
        if let p = pieces[t] { return p }
        let p = piece(t)
        pieces[t] = p
        return p
    }

    private func restore() {
        llama_memory_seq_rm(llama_get_memory(ctx), 0, -1, -1)
        _ = prefixState.withUnsafeBufferPointer { llama_state_seq_set_data(ctx, $0.baseAddress, $0.count, 0) }
    }

    public func generate(_ sentence: String) throws -> Generation {
        lock.lock()
        defer { lock.unlock() }
        restore()
        return useGrammar ? try generateGrammar(sentence) : try generateConstrained(sentence)
    }

    /** Model picks only where lines differ; shared text is written directly. */
    private func generateConstrained(_ sentence: String) throws -> Generation {
        let t0 = DispatchTime.now().uptimeNanoseconds
        let matcher = Matcher()
        var out = matcher.forced([])
        let toks = Self.tokenize(vocab, sentence + tail + String(decoding: out, as: UTF8.self), special: false)
        var pos = prefixTokens
        var idx = try decode(toks, from: pos, logitsLast: true)
        pos += toks.count
        var first = 0.0
        var steps = 0
        while steps < 40 {
            var pick: (t: llama_token, p: [UInt8], v: Int)?
            for k in [64, 1024] {
                for c in top(idx, k) {
                    let p = cachedPiece(c.id)
                    if p.isEmpty { continue }
                    let v = matcher.valid(out + p)
                    if v > 0 { pick = (c.id, p, v); break }
                }
                if pick != nil { break }
            }
            if steps == 0 { first = ms(since: t0) }
            steps += 1
            guard let pick else { break }
            out += pick.p
            if pick.v == 2 { break }
            var next = [pick.t]
            let f = matcher.forced(out)
            if !f.isEmpty {
                out += f
                if matcher.valid(out) == 2 { break }
                next += Self.tokenize(vocab, String(decoding: f, as: UTF8.self), special: false)
            }
            idx = try decode(next, from: pos, logitsLast: true)
            pos += next.count
        }
        return Generation(text: String(decoding: out, as: UTF8.self), tokens: steps, firstTokenMs: first, prefillTokens: toks.count, totalMs: ms(since: t0))
    }

    private func generateGrammar(_ sentence: String) throws -> Generation {
        let t0 = DispatchTime.now().uptimeNanoseconds
        llama_sampler_reset(grammar)
        let toks = Self.tokenize(vocab, sentence + tail, special: false)
        var pos = prefixTokens
        var idx = try decode(toks, from: pos, logitsLast: true)
        pos += toks.count
        var bytes: [UInt8] = []
        var first = 0.0
        var n = 0
        while n < 48 {
            let t = pickGrammar(idx)
            llama_sampler_accept(grammar, t)
            if n == 0 { first = ms(since: t0) }
            n += 1
            if llama_vocab_is_eog(vocab, t) { break }
            bytes += piece(t)
            if bytes.contains(UInt8(ascii: "}")) { break }
            idx = try decode([t], from: pos, logitsLast: true)
            pos += 1
        }
        return Generation(text: String(decoding: bytes, as: UTF8.self), tokens: n, firstTokenMs: first, prefillTokens: toks.count, totalMs: ms(since: t0))
    }
}
