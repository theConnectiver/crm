import { lazyScreen } from "../root/lazyPreload";

const DealList = lazyScreen(() => import("./DealList"));

export default {
  list: DealList,
};
