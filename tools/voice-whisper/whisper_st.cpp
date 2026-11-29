// Minimal single-threaded whisper.cpp binding for the browser (no pthreads, no
// SharedArrayBuffer, so it runs on any iOS Safari page). Plain C exports, used via cwrap.
#include "whisper.h"
#include <emscripten.h>
#include <string>
#include <cstdlib>
#include <cstring>
#include <malloc.h>

static whisper_context * g_ctx = nullptr;
static int g_used_model = 0;
static whisper_state * g_state = nullptr;
static std::string g_text;
static float g_last_ms[3] = {0, 0, 0}; // mel+encode, decode, total (from whisper timings)

extern "C" {

EMSCRIPTEN_KEEPALIVE int wst_init(const void * buf, size_t len, int flash_attn) {
    if (g_state) { whisper_free_state(g_state); g_state = nullptr; }
    if (g_ctx) { whisper_free(g_ctx); g_ctx = nullptr; }
    whisper_context_params cp = whisper_context_default_params();
    cp.use_gpu = false;
    cp.flash_attn = flash_attn != 0;
    g_ctx = whisper_init_from_buffer_with_params_no_state(const_cast<void *>(buf), len, cp);
    if (!g_ctx) return 0;
    g_used_model = mallinfo().uordblks;
    whisper_state * st = whisper_init_state(g_ctx);
    if (!st) { whisper_free(g_ctx); g_ctx = nullptr; return 0; }
    g_state = st;
    return 1;
}

EMSCRIPTEN_KEEPALIVE const char * wst_full(const float * pcm, int n, int audio_ctx, const char * prompt, int max_tokens) {
    g_text.clear();
    if (!g_ctx) return "";
    whisper_full_params p = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
    p.n_threads = 1;
    p.print_realtime = false; p.print_progress = false; p.print_timestamps = false; p.print_special = false;
    p.translate = false;
    p.language = "en";
    p.no_context = true;
    p.single_segment = true;
    p.no_timestamps = true;
    p.suppress_blank = true;
    p.temperature_inc = 0.0f;   // no fallback re-decodes: predictable latency
    p.greedy.best_of = 1;
    p.audio_ctx = audio_ctx;
    p.max_tokens = max_tokens; // caps repetition loops on short audio_ctx
    if (prompt && *prompt) p.initial_prompt = prompt;
    const double t0 = emscripten_get_now();
    if (whisper_full_with_state(g_ctx, g_state, p, pcm, n) != 0) return "";
    const int ns = whisper_full_n_segments_from_state(g_state);
    for (int i = 0; i < ns; ++i) g_text += whisper_full_get_segment_text_from_state(g_state, i);
    g_last_ms[0] = (float)(emscripten_get_now() - t0); g_last_ms[1] = 0; g_last_ms[2] = 0;
    return g_text.c_str();
}

EMSCRIPTEN_KEEPALIVE float wst_timing(int i) { return (i >= 0 && i < 3) ? g_last_ms[i] : 0; }
EMSCRIPTEN_KEEPALIVE int wst_used_model() { return g_used_model; }
EMSCRIPTEN_KEEPALIVE int wst_heap_used() { struct mallinfo mi = mallinfo(); return mi.uordblks; }
EMSCRIPTEN_KEEPALIVE const char * wst_sysinfo() { return whisper_print_system_info(); }

}
