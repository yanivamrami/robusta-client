/**
 * Model configuration for Claude Sonnet 4 via OpenRouter
 * 
 * Note: Context window size is hardcoded as OpenRouter API doesn't include
 * this information in chat completion responses. These values should be updated
 * if switching to a different model.
 * 
 * To query available models and their capabilities:
 * GET https://openrouter.ai/api/v1/models
 */
export const MODEL_CONFIG = {
    /** Model identifier for OpenRouter API */
    model: 'anthropic/claude-sonnet-4-6',

    /** Display name for UI */
    displayName: 'Claude Sonnet 4',

    /** Maximum context window size in tokens */
    contextWindow: 200000,

    /** Maximum tokens in a single completion response */
    maxOutputTokens: 8192
} as const;
