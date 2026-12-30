/**
 * The strict contract every template provider must satisfy.
 * A provider takes the running context and returns an object that is
 * merged back into it. The engine never inspects the returned shape.
 */
export interface Provider {
  name: string;
  description: string;
  execute(context: Record<string, any>): Promise<Record<string, any>>;
  /** Optional, for a source that reads one record at a time: the records a
   *  person can pick from. `param` is the context key `execute` reads the
   *  chosen id from. */
  records?: ProviderRecords;
  /** Optional, for a shared source: every name a template's `from` can use. */
  fields?(): Promise<Array<{ name: string; label: string }>>;
}

export interface ProviderRecords {
  param: string;
  /** What one record is called, shown to people (e.g. "CRM deal"). */
  label: string;
  list(): Promise<Array<{ id: string; label: string }>>;
  /** One record: the name to give a proposal made from it and, when it has
   *  one, its language. Null when there is no such record. */
  get(id: string): Promise<{ label: string; lang?: string } | null>;
}

/** Runtime guard so a malformed provider file fails loudly, not silently. */
export function isProvider(value: unknown): value is Provider {
  return (
    !!value &&
    typeof value === "object" &&
    typeof (value as Provider).name === "string" &&
    typeof (value as Provider).execute === "function"
  );
}
