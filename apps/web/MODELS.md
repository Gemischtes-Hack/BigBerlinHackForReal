# Model files

Weights are not in git. The app asks for them under `/models/`; whoever hosts the app serves that path, or the
build names another prefix in `VITE_COMPANION_ASSET_BASE` (see below).

| File under `/models/` | Size | SHA-256 | Source |
|---|---|---|---|
| `wander-lfm2.5-350m-r11-short-Q4_K_M.gguf` | 229 314 720 B | `af51bf95db3b79273ecac2018edc736c671ea53160664cdda93df8e7b9f7ec7d` | LFM2.5-350M trained on the companion commands (`tools/companion-training`, run r11, short prompt `Befehl als JSON.`), Q4_K_M |

The base model (`VITE_COMPANION_MODEL_URL=base`) still loads from Hugging Face.

## Get them

A public copy sits in the demo bucket:

```sh
mkdir -p ~/wander-models && cd ~/wander-models
curl -fLO https://storage.googleapis.com/wander-bbh-2026-models/v1/wander-lfm2.5-350m-r11-short-Q4_K_M.gguf
shasum -a 256 wander-lfm2.5-350m-r11-short-Q4_K_M.gguf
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

