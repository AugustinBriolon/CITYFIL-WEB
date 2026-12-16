/** A pipeline event, one JSON line: searches in the Workers' logs filter on `event` and the fields. */
export type PipelineEvent =
  | {
      event: "pipeline_hop";
      kind: string;
      hop: number;
      userId: string;
      outcome: "ran" | "skipped" | "failed";
      ms: number;
    }
  | { event: "pipeline_cap_reached"; kind: string; hop: number; userId: string }
  | { event: "pipeline_import_idle"; userId: string };

export function formatPipelineEvent(event: PipelineEvent): string {
  return JSON.stringify(event);
}

/** Cap reached is an error (alert on it); everything else is info. */
export function logPipelineEvent(event: PipelineEvent) {
  const line = formatPipelineEvent(event);
  if (event.event === "pipeline_cap_reached") console.error(line);
  else console.info(line);
}
