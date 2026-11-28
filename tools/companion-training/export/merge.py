"""Merge a downloaded LoRA adapter into its base model (fallback if the
hackathon repo's examples/tools/merge.py is not at hand).

    python merge.py my-model my-model-merged
"""
import sys

import torch
from peft import PeftConfig, PeftModel
from transformers import AutoModelForCausalLM, AutoTokenizer

src, dst = sys.argv[1], sys.argv[2]
base_id = PeftConfig.from_pretrained(src).base_model_name_or_path
try:
    base = AutoModelForCausalLM.from_pretrained(base_id, torch_dtype=torch.bfloat16)
    model = PeftModel.from_pretrained(base, src)
except Exception:
    # Qwen3.5 is a vision-language model; its adapter targets that class.
    from transformers import AutoModelForImageTextToText

    base = AutoModelForImageTextToText.from_pretrained(base_id, torch_dtype=torch.bfloat16)
    model = PeftModel.from_pretrained(base, src)
model.merge_and_unload().save_pretrained(dst)
try:
    tok = AutoTokenizer.from_pretrained(src)  # the adapter folder may carry the trained chat template
except Exception:
    tok = AutoTokenizer.from_pretrained(base_id)
tok.save_pretrained(dst)
print(f"{base_id} + {src} -> {dst}")
