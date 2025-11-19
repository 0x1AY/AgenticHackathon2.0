# Model Comparison for Quiz Answering

## Current: GPT-4o

- Speed: Fast (1-2s)
- Accuracy: ~74%
- Cost: Moderate

## Recommended Upgrades:

### Option 1: Claude 3.5 Sonnet (anthropic/claude-3.5-sonnet)

**Best for: Reasoning & Analysis**

- Better at multi-step logic ("Why" questions)
- Stronger synthesis from search results
- Expected: +5-8% accuracy
- Speed: Similar to GPT-4o
- Cost: Slightly higher

### Option 2: GPT-4 Turbo (openai/gpt-4-turbo)

**Best for: Recent knowledge**

- Better training cutoff date
- Good for 2024/2025 questions
- Expected: +3-5% accuracy
- Speed: Slightly slower
- Cost: Higher

### Option 3: DeepSeek V3 (deepseek/deepseek-chat)

**Best for: Technical questions**

- Strong on CVE, technical specs
- Good reasoning capabilities
- Expected: +5-7% on technical Qs
- Speed: Fast
- Cost: Very cheap

### Option 4: o1-preview (openai/o1-preview)

**Best for: Hard reasoning**

- Best reasoning model available
- Excellent for "synthesis" questions
- Expected: +10-15% accuracy
- Speed: SLOW (10-30s)
- Cost: Very expensive
- **Recommended for Level 3 questions only**

## Implementation Strategy:

### Hybrid Approach (Best ROI):

1. **Quick questions**: GPT-4o (current)
2. **Technical/specific**: Claude 3.5 Sonnet
3. **"Why/How" reasoning**: Claude or o1-mini
4. **Synthesis/Priority**: o1-preview

### How to switch models:

In n8n OpenRouter node, change:

```
"model": "openai/gpt-4o"
```

To:

```
"model": "anthropic/claude-3.5-sonnet"
```

## Cost Analysis (per 1M tokens):

- GPT-4o: $2.50 input / $10 output
- Claude 3.5 Sonnet: $3 input / $15 output
- o1-preview: $15 input / $60 output
- DeepSeek V3: $0.14 input / $0.28 output (!)

Average quiz: ~500 input + 50 output tokens = $0.0015 per question (GPT-4o)
