/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        PiniaStore
 * CVM-Role:        Model
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     The main application store entry point
 *
 * END HEADER
 */

export { useConfigStore } from "./config";
export { useDocumentCollaborationStore } from "./document-collaboration-store";
export { useDocumentTreeStore } from "./document-tree-store";
export { useFolderTree } from "./folder-tree";
export { useIgnoreRulesStore } from "./ignore-rules-store";
export { useLRTStore } from "./lrt-store";
export { useStatisticsStore } from "./statistics-store";
export { useTagsStore } from "./tags-store";
export { useWindowStateStore } from "./window-state-store";
export {
  useDescriptor,
  useDescriptors,
  useFilesInside,
  useFolderChildren,
  usePathMatches,
  useWorkspaceStore,
} from "./workspace-store";
export { useWritingTargetsStore } from "./writing-targets-store";
