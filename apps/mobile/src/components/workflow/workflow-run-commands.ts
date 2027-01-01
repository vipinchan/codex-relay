import type {
  applyWorkflowRevision,
  controlWorkflowRun,
  decideWorkflowRun,
  previewWorkflowRevision,
  setWorkflowRunArchived,
  submitWorkflowManual,
  updateWorkflowRunMetadata,
} from "@/lib/codex-relay-api";

type WorkflowRunPorts = {
  controlWorkflowRun: typeof controlWorkflowRun;
  decideWorkflowRun: typeof decideWorkflowRun;
  previewWorkflowRevision: typeof previewWorkflowRevision;
  applyWorkflowRevision: typeof applyWorkflowRevision;
  submitWorkflowManual: typeof submitWorkflowManual;
  setWorkflowRunArchived: typeof setWorkflowRunArchived;
  updateWorkflowRunMetadata: typeof updateWorkflowRunMetadata;
};

/** Bind commands to the rendered run revision; the API remains the authority for stale submissions. */
export function bindWorkflowRunCommands(ports: WorkflowRunPorts, id: string, revision?: number) {
  const requiredRevision = () => {
    if (revision === undefined) throw Error("Workflow run is not loaded.");
    return revision;
  };
  return {
    controlWorkflowRun(action: Parameters<typeof controlWorkflowRun>[1], taskId?: string) {
      return taskId === undefined
        ? ports.controlWorkflowRun(id, action, requiredRevision())
        : ports.controlWorkflowRun(id, action, requiredRevision(), taskId);
    },
    decideWorkflowRun(input: Omit<Parameters<typeof decideWorkflowRun>[1], "expectedRevision">) {
      return ports.decideWorkflowRun(id, { ...input, expectedRevision: requiredRevision() });
    },
    previewWorkflowRevision(stageId: string) {
      return ports.previewWorkflowRevision(id, stageId);
    },
    applyWorkflowRevision(input: Parameters<typeof applyWorkflowRevision>[1]) {
      // This is the revision of the explicitly reviewed preview, never silently overwritten.
      return ports.applyWorkflowRevision(id, input);
    },
    submitWorkflowManual(
      input: Omit<Parameters<typeof submitWorkflowManual>[1], "expectedRevision">,
    ) {
      return ports.submitWorkflowManual(id, { ...input, expectedRevision: requiredRevision() });
    },
    updateWorkflowRunMetadata(
      input: Omit<Parameters<typeof updateWorkflowRunMetadata>[1], "expectedRevision">,
    ) {
      return ports.updateWorkflowRunMetadata(id, {
        ...input,
        expectedRevision: requiredRevision(),
      });
    },
    setWorkflowRunArchived(
      input: Omit<Parameters<typeof setWorkflowRunArchived>[1], "expectedRevision">,
    ) {
      return ports.setWorkflowRunArchived(id, { ...input, expectedRevision: requiredRevision() });
    },
  };
}
