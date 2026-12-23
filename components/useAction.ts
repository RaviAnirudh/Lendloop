import { ConvexError } from "convex/values";
import { useState } from "react";

/** Run a mutation with a pending flag and a readable error message. */
export function useAction() {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function run(action: () => Promise<unknown>): Promise<boolean> {
    setError(null);
    setPending(true);
    try {
      await action();
      return true;
    } catch (caught) {
      setError(
        caught instanceof ConvexError
          ? String(caught.data)
          : "Something went wrong. Please try again.",
      );
      return false;
    } finally {
      setPending(false);
    }
  }

  return { run, error, pending };
}
