# Model files

Weights are not in git. The app asks for them under `/models/`; whoever hosts the app serves that path, or the
build names another prefix in `VITE_COMPANION_ASSET_BASE` (see below).

| File under `/models/` | Size | SHA-256 | Source |
|---|---|---|---|
| `wander-lfm2.5-350m-r11-short-Q4_K_M.gguf` | 229 314 720 B | `af51bf95db3b79273ecac2018edc736c671ea53160664cdda93df8e7b9f7ec7d` | LFM2.5-350M trained on the companion commands (`tools/companion-training`, run r11, short prompt `Befehl als JSON.`), Q4_K_M |
| `LFM2.5-350M-Q4_K_M.gguf` | 229 312 224 B | `7e6f72643caafc9a68256686638c4d7916f2cec76d1df478d4c3ddcd95a6aed4` | untrained base, [LiquidAI/LFM2.5-350M-GGUF](https://huggingface.co/LiquidAI/LFM2.5-350M-GGUF) Q4_K_M as published; the base side of `/benchmark` |
| `voice/whisper/ggml-tiny.en-q8_0.bin` | 43 550 795 B | `5bc2b3860aa151a4c6e7bb095e1fcce7cf12c7b020ca08dcec0c6d018bb7dd94` | whisper.cpp tiny.en q8_0, [ggerganov/whisper.cpp](https://huggingface.co/ggerganov/whisper.cpp) (MIT) |
| `voice/phonon/model.q8.gguf` | 64 512 352 B | `a7d9aad2cd6dc66473f24a08bc6d2939030ef4d751ef82349361fbef3272dbae` | Gradium Phonon 31m English, [gradium/phonon-31m-en](https://huggingface.co/gradium/phonon-31m-en) at `92741c5b`, the default model of `phonon-tts` 0.8.0 |
| `voice/phonon/tokenizer.json` | 277 967 B | `691a00068fa7b989f2f3e5ae5daa2d1a5bb319f2d5360deafcfb19a8bb6e7936` | same repo |
| `voice/phonon/config.json` | 4 634 B | `b5d0f88353638370d94035b7d73d7d6577c0554d78f8d7ecfd40490aae39ae85` | same repo |
| `voice/phonon/default-voice.safetensors` | 256 136 B | `dc537478eaadc1a5257fcda2e3501ab81e14c111a5d95a5838f350db2afd0f1a` | same repo |

The base model as companion (`VITE_COMPANION_MODEL_URL=base`) still loads from Hugging Face; `/benchmark` reads the copy under `/models/`.

## Get them

A public copy sits in the demo bucket:

```sh
mkdir -p ~/wander-models && cd ~/wander-models
base=https://storage.googleapis.com/wander-bbh-2026-models/v1
for f in wander-lfm2.5-350m-r11-short-Q4_K_M.gguf LFM2.5-350M-Q4_K_M.gguf voice/whisper/ggml-tiny.en-q8_0.bin \
  voice/phonon/model.q8.gguf voice/phonon/tokenizer.json voice/phonon/config.json \
  voice/phonon/default-voice.safetensors; do
  mkdir -p "$(dirname "$f")" && curl -fL -o "$f" "$base/$f"
done
shasum -a 256 wander-lfm2.5-350m-r11-short-Q4_K_M.gguf voice/*/*
```

## Serve them

`vite dev` and `vite preview` serve the folder named by `WANDER_MODELS_DIR` under `/models/`:

```sh
WANDER_MODELS_DIR=~/wander-models npm run dev -w @wander/web
```

In production put the same layout behind `/models/` (static host or bucket with CORS for the app's origin, no gzip transcoding: the loader reads `Content-Length` and uses range requests). The first online visit stores the model on the device (origin private file system, else the Cache API); later visits, also offline, load it from there.

## Another host for the files

`VITE_COMPANION_ASSET_BASE` (public build variable, default `/models`) replaces the `/models` prefix for the
companion GGUF and the offline voice weights, e.g. for a host that does not serve `/models/` itself (Render):

```sh
VITE_COMPANION_ASSET_BASE=https://storage.googleapis.com/wander-bbh-2026-models/v1
```

The files keep the layout of the table above below that prefix. The bucket must be readable without sign-in and
list the app's origin in its CORS rules (GET and HEAD, `Range` request header, `Content-Length`/`Content-Range`
exposed); `deploy/gcp/bucket.sh` sets them. The variable is read at build time, so set it before `npm run build`.

