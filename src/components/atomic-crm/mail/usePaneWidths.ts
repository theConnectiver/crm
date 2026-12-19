import { useColumnWidths } from "../misc/useColumnWidths";

export const FOLDERS_PANE_WIDTH = 288;
export const FOLDERS_PANE_MIN_WIDTH = 200;
export const LIST_PANE_MIN_WIDTH = 340;
export const READING_PANE_MIN_WIDTH = 440;

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

/**
 * The folders and list pane widths the user chose (kept in the browser store),
 * limited so the reading pane always keeps its minimum. `room` is the width of
 * the panes row; `foldersInline` tells whether the folders take part of it.
 * `list` is undefined while the list keeps its automatic (flexible) width.
 */
export function usePaneWidths(room: number, foldersInline: boolean) {
  const [stored, setStored, reset] = useColumnWidths("mail.pane-widths");
  const foldersMax = Math.max(
    FOLDERS_PANE_MIN_WIDTH,
    room - LIST_PANE_MIN_WIDTH - READING_PANE_MIN_WIDTH,
  );
  // What the user asked for; the layout switch is based on it, so a narrow
  // window moves the folders to the drawer instead of shrinking them.
  const foldersWanted = Math.max(
    FOLDERS_PANE_MIN_WIDTH,
    stored.folders ?? FOLDERS_PANE_WIDTH,
  );
  const folders =
    stored.folders === undefined
      ? FOLDERS_PANE_WIDTH
      : Math.min(foldersWanted, foldersMax);
  const listMax = Math.max(
    LIST_PANE_MIN_WIDTH,
    room - READING_PANE_MIN_WIDTH - (foldersInline ? folders : 0),
  );
  const listWanted = Math.max(
    LIST_PANE_MIN_WIDTH,
    stored.list ?? LIST_PANE_MIN_WIDTH,
  );
  const list =
    stored.list === undefined ? undefined : Math.min(listWanted, listMax);
  return {
    folders,
    foldersWanted,
    foldersMin: FOLDERS_PANE_MIN_WIDTH,
    foldersMax,
    list,
    listWanted,
    listMin: LIST_PANE_MIN_WIDTH,
    listMax,
    setFolders: (width: number) =>
      setStored("folders", clamp(width, FOLDERS_PANE_MIN_WIDTH, foldersMax)),
    setList: (width: number) =>
      setStored("list", clamp(width, LIST_PANE_MIN_WIDTH, listMax)),
    resetFolders: () => reset("folders"),
    resetList: () => reset("list"),
  };
}
