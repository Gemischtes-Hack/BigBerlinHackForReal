# Wander on Google Cloud: cost estimate for the demo

Prices are Google's public USD list prices, read on 28.11.2026 from the pages linked below.
A billing account in **EUR** is charged Google's EUR SKU prices, which roughly match USD × the
exchange rate. All amounts below are USD.

Setup: Cloud Run in `europe-west3` (Frankfurt, a Tier-2 region; `europe-west6` Zürich and
`europe-west10` Berlin have the same Tier-2 price). 1 vCPU, 1 GiB, request-based billing,
max 3 instances. Bucket in `europe-west3`, Standard class, about 338 MB of model files.

## Unit prices

| Item | Price | Source |
|---|---|---|
| Cloud Run CPU, active (Tier 2) | $0.0000336 per vCPU-s | [run/pricing](https://cloud.google.com/run/pricing) |
| Cloud Run memory, active (Tier 2) | $0.0000035 per GiB-s | same |
| Cloud Run idle min instance (Tier 2) | $0.0000035 per vCPU-s + $0.0000035 per GiB-s | same |
| Cloud Run requests | $0.40 per million | same |
| Cloud Run free tier (each month, per billing account) | 180,000 vCPU-s, 360,000 GiB-s, 2 M requests. Google applies it as a discount at Tier-1 prices, worth about $5.20 | same, plus [free-cloud-features](https://cloud.google.com/free/docs/free-cloud-features) |
| GCS Standard storage, europe-west3 | $0.023 per GiB-month (Zürich $0.025) | [storage/pricing](https://cloud.google.com/storage/pricing) |
| GCS Class B (GET), regional | $0.0004 per 1,000 | same |
| GCS data transfer to the internet ("worldwide, excl. Asia & Australia") | $0.12 per GiB (0 to 10 TiB) | same, under "General network usage" |
| GCS free tier | US regions only, so it does not apply in Europe | free-cloud-features |
| Secret Manager | 6 active versions and 10,000 accesses free, then $0.06 per version-month and $0.03 per 10k | [secret-manager/pricing](https://cloud.google.com/secret-manager/pricing) |
| Cloud Build | 2,500 build-minutes per month free (e2-standard-2) | free-cloud-features |
| Artifact Registry | 0.5 GB free | free-cloud-features |

The paid Cloud Build and Artifact Registry rates could not be read from the pages. At our usage
(a few 5-minute builds and an image of about 0.3 GB per revision) they stay at or near zero.

## Download size per phone

| File | Size | Served from |
|---|---|---|
| Companion GGUF (`wander-lfm2.5-350m-r11-short-Q4_K_M.gguf`) | 229.3 MB | bucket |
| Phonon TTS `model.q8.gguf` + tokenizer, config, voice | 65.0 MB | bucket |
| whisper tiny.en q8_0 | 43.6 MB | bucket |
| App shell, map, voice runtime and packs (brotli) | about 6 MB | Cloud Run |
| **Total** | **about 344 MB, or 0.32 GiB** | |

## Scenarios

| Scenario | Bucket transfer | Cloud Run | Total |
|---|---|---|---|
| 50 phones load everything | 15.7 GiB × $0.12 = **$1.89** | free tier | **about $2** |
| 300 phones load everything | 94.4 GiB × $0.12 = **$11.33** | about $0.20 transfer, compute in free tier | **about $12** |
| `min-instances=1` for one 10 h judging day | n/a | 36,000 s × ($0.0000035 + $0.0000035) = **$0.25** | in the free tier |
| `min-instances=1` forgotten for a month | n/a | **about $18 per month** (free tier offsets about $5) | about $13 |
| Storage (338 MB for a month) + operations | $0.01 | n/a | under $0.05 |
| Secrets (7 versions) | n/a | n/a | about $0.06 per month |

**Expected for the demo weekend: $2 to $15, which is about €2 to €14.**
Almost all of it is bucket transfer and scales with the number of phones. Cloud Run compute stays
inside the free tier.

## Recommendation

- **`MIN_INSTANCES=1` from just before judging until the end of the day**, then back to 0. This
  removes the 2 to 4 s cold start on the first scan and costs about $0.25 per day:
  `gcloud run services update wander --region=europe-west3 --min-instances=1 --project=$PROJECT_ID`
  (and `--min-instances=0` afterwards).
- Keep `MAX_INSTANCES=3`. That caps compute, and it also caps how fast someone holding the URL can
  burn partner credits.
- **Budget alert at €20** (`budget.sh`, alerts at 50/90/100 %). A budget only alerts; it never
  stops spending.
- Risk that remains: the bucket is public, so anyone can download the 0.32 GiB model set again
  and again, at $0.04 per full download. 500 extra downloads cost about $19. The alert covers
  this. If it happens, run `gcloud storage buckets remove-iam-policy-binding gs://$PROJECT_ID-models --member=allUsers --role=roles/storage.objectViewer`
  to stop public reads right away (phones that already hold the files keep working offline).

## New-customer credit

New Google Cloud customers get a **$300 Welcome credit for 90 days**. It applies only if the
account was never a paying customer of Google Cloud, Google Maps Platform or Firebase and has
never used the Free Trial before
([free-cloud-features](https://cloud.google.com/free/docs/free-cloud-features)). An existing billing
account that has paid for Google Cloud before usually does not qualify. Check under Console > Billing >
Credits. Whether or not it applies, this demo costs a few euros.
