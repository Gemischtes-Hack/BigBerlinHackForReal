import Foundation

// Constrained decoding without a grammar engine (port of
// src/lib/companion/constrained.ts): the output must stay a prefix of one of
// the allowed command lines; "#" stands for 1-4 digits (minutes). Text that all
// remaining lines share is written without asking the model.

enum Candidates {
    static let all: [[UInt8]] = Schema.order.flatMap { name -> [[UInt8]] in
        var lines = [#"{"befehl":"\#(name)""#]
        for f in Schema.fields[name] ?? [] {
            let spec = Schema.values[name]![f]!
            var alts = spec.values.map { $0.map { "\"\($0)\"" } } ?? ["#"]
            if spec.nullable { alts.append("null") }
            lines = lines.flatMap { l in alts.map { "\(l),\"\(f)\":\($0)" } }
        }
        return lines.map { Array(($0 + "}").utf8) }
    }
}

private let HASH = UInt8(ascii: "#"), ZERO = UInt8(ascii: "0"), NINE = UInt8(ascii: "9")

/** 0: not a prefix of c; 1: a proper prefix; 2: exactly c. j: how much of c was consumed. */
func matchPrefix(_ out: [UInt8], _ c: [UInt8]) -> (r: Int, j: Int) {
    var i = 0, j = 0
    while i < out.count {
        if j >= c.count { return (0, j) }
        if c[j] == HASH {
            var k = 0
            while i < out.count && k < 4 && out[i] >= ZERO && out[i] <= NINE {
                if k == 0 && out[i] == ZERO { return (0, j) }
                i += 1; k += 1
            }
            if k == 0 { return (0, j) }
            if i >= out.count { return (1, j) }
            j += 1
            continue
        }
        if out[i] != c[j] { return (0, j) }
        i += 1; j += 1
    }
    return (j == c.count ? 2 : 1, j)
}

struct Matcher {
    var cands = Candidates.all

    func valid(_ out: [UInt8]) -> Int {
        var best = 0
        for c in cands {
            best = max(best, matchPrefix(out, c).r)
            if best == 2 { break }
        }
        return best
    }

    func forced(_ out: [UInt8]) -> [UInt8] {
        let rest = cands.compactMap { c -> ArraySlice<UInt8>? in
            let m = matchPrefix(out, c)
            return m.r == 1 ? c[m.j...] : nil
        }
        guard let first = rest.first else { return [] }
        var k = 0
        while k < first.count {
            let ch = first[first.startIndex + k]
            if ch == HASH || rest.contains(where: { $0.count <= k || $0[$0.startIndex + k] != ch }) { break }
            k += 1
        }
        return Array(first.prefix(k))
    }
}
