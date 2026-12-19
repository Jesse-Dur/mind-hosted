export function creationResult<T>(entity: T, queued: Promise<void>) {
  const persisted = queued.then(() => entity)
  // Most callers only need the optimistic entity. Keep the rejection available to callers that await it.
  void persisted.catch(console.error)
  return { entity, persisted }
}
