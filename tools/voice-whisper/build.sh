#!/bin/zsh
# Builds apps/web/public/voice/whisper/whisper.{js,wasm}: whisper.cpp
# (commit 79b11911d9d38c4be2fc7dc8b4efeff3324c090f with whisper.cpp-browser.patch),
# single-threaded with WASM SIMD and no pthreads, so it runs on any iOS Safari page
# without cross-origin isolation.
#
#   WHISPER_SRC=~/src/whisper.cpp EMSDK=~/src/emsdk tools/voice-whisper/build.sh
#
# Needs emsdk, cmake and ninja.
set -e
HERE=${0:A:h}
OUT_DIR=${HERE:h:h}/apps/web/public/voice/whisper
W=${WHISPER_SRC:?set WHISPER_SRC to a whisper.cpp checkout}
source ${EMSDK:?set EMSDK to an emsdk checkout}/emsdk_env.sh >/dev/null 2>&1
git -C $W apply --check $HERE/whisper.cpp-browser.patch 2>/dev/null && git -C $W apply $HERE/whisper.cpp-browser.patch
B=${BUILD_DIR:-$W/build-wasm-st}
FLAGS="-DGGML_SCHED_MAX_SPLIT_INPUTS=4 -DGGML_SCHED_MAX_BACKENDS=2"
nice -n 10 emcmake cmake -S $W -B $B -G Ninja -DCMAKE_BUILD_TYPE=Release \
  -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_EXAMPLES=OFF -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF \
  -DGGML_OPENMP=OFF -DGGML_NATIVE=OFF -DEMSCRIPTEN_SYSTEM_PROCESSOR=wasm -DWHISPER_SDL2=OFF \
  -DCMAKE_C_FLAGS="$FLAGS" -DCMAKE_CXX_FLAGS="$FLAGS" >/dev/null
nice -n 10 cmake --build $B -j 3 --target whisper
LIBS=($(find $B -name '*.a'))
nice -n 10 em++ -O3 -msimd128 -std=c++17 -I$W/include -I$W/ggml/include $HERE/whisper_st.cpp $LIBS -o $OUT_DIR/whisper.js \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createWhisper -sENVIRONMENT=web,worker \
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=64MB -sMAXIMUM_MEMORY=1024MB -sSTACK_SIZE=5MB \
  -sEXPORTED_FUNCTIONS=_wst_init,_wst_full,_wst_timing,_wst_sysinfo,_wst_heap_used,_wst_used_model,_malloc,_free \
  -sEXPORTED_RUNTIME_METHODS=cwrap,HEAPU8,HEAPF32,UTF8ToString,stringToNewUTF8 \
  -sFILESYSTEM=0
ls -la $OUT_DIR
