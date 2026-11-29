#!/usr/bin/env bash
# Budget alert for the Wander project (alerts only: a budget never stops spending).
#   BILLING_ACCOUNT=XXXXXX-XXXXXX-XXXXXX ./budget.sh
# Mails go to the billing account admins at 50 %, 90 % and 100 % of actual spend.
set -euo pipefail
source "$(dirname "$0")/lib.sh"
guard_project
: "${BILLING_ACCOUNT:?set BILLING_ACCOUNT (gcloud billing accounts list)}"
: "${BUDGET_AMOUNT:=20}"
NAME="wander ${PROJECT_ID} ${BUDGET_AMOUNT}"

gc services enable billingbudgets.googleapis.com >/dev/null
currency="$(gcloud billing accounts describe "$BILLING_ACCOUNT" --format='value(currencyCode)')"
[[ -n "$currency" ]] || die "could not read the billing account currency"
[[ "$currency" == EUR ]] || warn "billing account currency is $currency: budget is ${BUDGET_AMOUNT} ${currency}"

if gcloud billing budgets list --billing-account="$BILLING_ACCOUNT" --billing-project="$PROJECT_ID" --format='value(displayName)' | grep -qxF "$NAME"; then
  log "budget '$NAME' exists"
  exit 0
fi
number="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
gcloud billing budgets create --billing-account="$BILLING_ACCOUNT" --billing-project="$PROJECT_ID" \
  --display-name="$NAME" --budget-amount="${BUDGET_AMOUNT}${currency}" \
  --filter-projects="projects/${number}" --calendar-period=month \
  --threshold-rule=percent=0.5 --threshold-rule=percent=0.9 --threshold-rule=percent=1.0 >/dev/null
log "budget '$NAME' created (alerts at 50/90/100 %)"
