/**
 * The Artifacts binding for long tests, asking git for each object once
 * (D192, PAR-115).
 *
 * The local simulator answers every read by starting several git processes,
 * one after another, and a web page of the skills bank reads the same folders
 * again and again. Those processes are nearly all of the time these tests
 * take. A folder or a file is asked for by the hash of its content, so its
 * answer can never change: here the first answer is kept, by repo and hash,
 * for as long as this binding is used.
 *
 * Not a mock: git gives every answer. Which commit is newest, the history,
 * commits, tokens and pushes go to git every time, and so does a read that
 * failed or found nothing. The adapter's own tests (artifacts.test.ts, the
 * conformance suite) use the plain binding.
 */
export function askingGitOnce(artifacts: Artifacts): Artifacts {
  const kept = new Map<string, Promise<unknown>>();
  const once = <T>(key: string, read: () => Promise<T | null>): Promise<T | null> => {
    const found = kept.get(key) as Promise<T | null> | undefined;
    if (found) return found;
    const reading = read();
    kept.set(key, reading);
    const forget = () => void kept.delete(key);
    reading.then((value) => value ?? forget(), forget);
    return reading;
  };
  return {
    ...artifacts,
    get: async (name: string) => {
      const repo = await artifacts.get(name);
      return {
        ...repo,
        // Plain copies: the adapter releases what the binding returned when it's done with it.
        readTree: async (hash: string) => (await once(`${name} ${hash} tree`, async () => (await repo.readTree(hash))?.map((e) => ({ ...e })) ?? null))?.map((e) => ({ ...e })) ?? null,
        readBlob: (hash: string) => once(`${name} ${hash} blob`, () => repo.readBlob(hash)),
      };
    },
  };
}
