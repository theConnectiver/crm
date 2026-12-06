// The stage of the deal just created. The creation dialog closes onto a fresh
// board, which opens its phone tab on this stage so the new deal is in view.
let stageToShow: string | null = null;

export const showStageOnBoard = (stage: string) => {
  stageToShow = stage;
};

export const takeStageToShow = () => {
  const stage = stageToShow;
  stageToShow = null;
  return stage;
};
