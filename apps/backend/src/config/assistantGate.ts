/**
 * Platform-wide kill switch for the in-app AI Assistant feature.
 *
 * When off, the backend behaves as if the endpoint does not exist (404) so
 * disabled accounts cannot infer the feature is coming. This is independent
 * from per-account AccountFeature gating, which is enforced separately and
 * surfaces a 403 once the global gate passes.
 *
 * Default: unset → off. Must be explicitly set to "true" in prod before any
 * user can reach the endpoint.
 */
export function isAssistantGloballyEnabled(): boolean {
  return process.env.ASSISTANT_ENABLED === "true";
}
