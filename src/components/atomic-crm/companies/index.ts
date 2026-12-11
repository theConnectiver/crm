import { lazyScreen } from "../root/lazyPreload";

// Each screen is its own chunk, loaded when its route opens (the Suspense
// boundary is in the Layout).
const CompanyList = lazyScreen(() =>
  import("./CompanyList").then((m) => ({ default: m.CompanyList })),
);
const CompanyCreate = lazyScreen(() =>
  import("./CompanyCreate").then((m) => ({ default: m.CompanyCreate })),
);
const CompanyShow = lazyScreen(() =>
  import("./CompanyShow").then((m) => ({ default: m.CompanyShow })),
);
const CompanyEdit = lazyScreen(() =>
  import("./CompanyEdit").then((m) => ({ default: m.CompanyEdit })),
);

export default {
  list: CompanyList,
  create: CompanyCreate,
  edit: CompanyEdit,
  show: CompanyShow,
};
