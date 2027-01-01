import type { DB } from "./workflow/store-support.js";
import { createStorageStore } from "./workflow/store-storage.js";
import { initializeWorkflowStore } from "./workflow/store-migrations.js";
import { createTemplatesStore } from "./workflow/store-templates.js";
import { createQueriesStore } from "./workflow/store-queries.js";
import { createFanoutStore } from "./workflow/store-fanout.js";
import { createExecutionCoreStore } from "./workflow/store-execution-core.js";
import { createAttemptsStore } from "./workflow/store-attempts.js";
import { createReviewsStore } from "./workflow/store-reviews.js";
import { createCollaborationStore } from "./workflow/store-collaboration.js";
import { createManualScriptStore } from "./workflow/store-manual-script.js";
import { createRunControlsStore } from "./workflow/store-run-controls.js";
import { createPreflightStore } from "./workflow/store-preflight.js";
import { createRevisionsStore } from "./workflow/store-revisions.js";
export {
  WorkflowLightConflict,
  ensureWorkflowDirectory,
  workflowWorkspaceIdentity,
  verifyWorkflowWorkspace,
  assertWorkflowLightBotUnreferenced,
} from "./workflow/store-support.js";

// Composition root: one database, explicit repositories and transaction-aware execution ports.
export async function createWorkflowLightStore(db: DB) {
  await initializeWorkflowStore(db);
  const storage = createStorageStore(db);
  const templates = createTemplatesStore(db);
  const queries = createQueriesStore(db);
  const fanout = createFanoutStore(db);
  const executionCore = createExecutionCoreStore(fanout);
  const attempts = createAttemptsStore(db, executionCore, fanout);
  const reviews = createReviewsStore(db, fanout, executionCore);
  const collaboration = createCollaborationStore(db, executionCore);
  const manualScript = createManualScriptStore(db, executionCore);
  const runControls = createRunControlsStore(db, fanout, executionCore, queries);
  const preflight = createPreflightStore(db, queries);
  const revisions = createRevisionsStore(db, executionCore);
  return {
    getGroupTemplate: templates.getGroupTemplate,
    listGroupTemplates: templates.listGroupTemplates,
    createGroupTemplate: templates.createGroupTemplate,
    editGroupTemplate: templates.editGroupTemplate,
    publishGroupTemplate: templates.publishGroupTemplate,
    archiveGroupTemplate: templates.archiveGroupTemplate,
    getGroupVersion: templates.getGroupVersion,
    preflight: preflight.preflight,
    verifyPreflight: preflight.verifyPreflight,
    getTemplate: templates.getTemplate,
    listTemplates: templates.listTemplates,
    listTemplateVersions: templates.listTemplateVersions,
    listVersionInstances: templates.listVersionInstances,
    listBotTemplateReferences: templates.listBotTemplateReferences,
    createTemplate: templates.createTemplate,
    editTemplate: templates.editTemplate,
    publishTemplate: templates.publishTemplate,
    archiveTemplate: templates.archiveTemplate,
    deleteDraftTemplate: templates.deleteDraftTemplate,
    cancelDraft: runControls.cancelDraft,
    pauseRun: runControls.pauseRun,
    manualReceipt: manualScript.manualReceipt,
    completeManual: manualScript.completeManual,
    approveScript: manualScript.approveScript,
    finishScript: manualScript.finishScript,
    resumeRun: runControls.resumeRun,
    cancelRun: runControls.cancelRun,
    getRun: queries.getRun,
    getStorageSummary: storage.getStorageSummary,
    updateRunMetadata: runControls.updateRunMetadata,
    setRunArchived: runControls.setRunArchived,
    listRunEvents: queries.listRunEvents,
    claimWorkflowNotification: runControls.claimWorkflowNotification,
    previewRevision: revisions.previewRevision,
    applyRevision: revisions.applyRevision,
    materializeFanoutTasks: fanout.materializeFanoutTasks,
    claimFanoutTasks: fanout.claimFanoutTasks,
    retryFanoutTask: fanout.retryFanoutTask,
    reworkAcceptedFanoutTask: fanout.reworkAcceptedFanoutTask,
    listExecutionSlots: queries.listExecutionSlots,
    listRuns: queries.listRuns,
    createRun: preflight.createRun,
    startRun: attempts.startRun,
    retryStage: attempts.retryStage,
    attachReply: attempts.attachReply,
    markSending: attempts.markSending,
    markStarted: attempts.markStarted,
    finishAttempt: attempts.finishAttempt,
    attachReviewReply: reviews.attachReviewReply,
    markReviewSending: reviews.markReviewSending,
    markReviewStarted: reviews.markReviewStarted,
    finishReview: reviews.finishReview,
    settleReview: reviews.settleReview,
    reconciliationReceipt: queries.reconciliationReceipt,
    reconcileReview: reviews.reconcileReview,
    reconcileAttempt: attempts.reconcileAttempt,
    decide: attempts.decide,
    settleAttempt: attempts.settleAttempt,
    returnToCollaboration: collaboration.returnToCollaboration,
    reserveCollaborativeTurn: collaboration.reserveCollaborativeTurn,
    submitCollaboration: collaboration.submitCollaboration,
    isWorkflowConversation: queries.isWorkflowConversation,
    isWorkflowThread: queries.isWorkflowThread,
    reserveSupplement: collaboration.reserveSupplement,
    finishSupplement: collaboration.finishSupplement,
    listAttempts: queries.listAttempts,
    getArtifact: queries.getArtifact,
    getMaterial: queries.getMaterial,
  };
}
