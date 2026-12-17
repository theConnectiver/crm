import ts from "typescript";
import * as lucide from "lucide-react";
import { NAV_ITEMS } from "../layout/navModel";
import { ACTION_ICONS, COMPOSED_ICONS } from "./actionIcons";

// Screens converted to icon buttons (UX-IconActions-1 and 2).
const screens = import.meta.glob(
  [
    "../mail/**/*.tsx",
    "../calendar/**/*.tsx",
    "../layout/**/*.tsx",
    "../dashboard/**/*.tsx",
    "../contacts/**/*.tsx",
    "../hub/**/*.tsx",
    "../companies/**/*.tsx",
    "../deals/**/*.tsx",
    "../tasks/**/*.tsx",
    "../notes/**/*.tsx",
    "../tags/**/*.tsx",
    "../settings/**/*.tsx",
    "../admin/**/*.tsx",
    "../system/**/*.tsx",
    "../ai-access/**/*.tsx",
    "../phones/**/*.tsx",
    "../assistant/**/*.tsx",
    "../dataImport/**/*.tsx",
    "../misc/**/*.tsx",
    "../../admin/**/*.tsx",
    "!../**/*.stories.tsx",
    "!../misc/IconAction.tsx",
    "!../misc/actionIcons.ts",
    "!../**/*.test.tsx",
    "!../../admin/**/*.test.tsx",
  ],
  { query: "?raw", import: "default", eager: true },
) as Record<string, string>;

// The accessible-name check also covers the screens outside the list above.
const namedScreens = {
  ...screens,
  ...(import.meta.glob(
    [
      "../search/**/*.tsx",
      "../pwa/**/*.tsx",
      "../../ui/**/*.tsx",
      "!../**/*.test.tsx",
      "!../../ui/**/*.test.tsx",
    ],
    { query: "?raw", import: "default", eager: true },
  ) as Record<string, string>),
};

const registry = Object.entries(ACTION_ICONS);

describe("the action icon registry", () => {
  it("gives every action its own icon", () => {
    const seen = new Map<unknown, string>();
    const shared: string[] = [];
    for (const [action, icon] of registry) {
      const first = seen.get(icon);
      if (first) shared.push(`${first} and ${action}`);
      else seen.set(icon, action);
    }
    expect(shared).toEqual([]);
  });

  it("never reuses the icon of a sidebar entry for an action", () => {
    const nav = new Set<unknown>(NAV_ITEMS.map((entry) => entry.icon));
    const clash = registry
      .filter(([, icon]) => nav.has(icon))
      .map(([action]) => action);
    expect(clash).toEqual([]);
  });

  it("only holds lucide icons", () => {
    const known = new Set<unknown>([
      ...Object.values(lucide),
      ...COMPOSED_ICONS,
    ]);
    const stray = registry
      .filter(([, icon]) => !known.has(icon))
      .map(([action]) => action);
    expect(stray).toEqual([]);
  });
});

describe("the converted screens", () => {
  const importedIcons = (source: string): string[] =>
    [...source.matchAll(/import\s*\{([^}]*)\}\s*from\s*"lucide-react"/g)]
      .flatMap((match) => match[1].split(","))
      .map((part) => part.trim().split(/\s+as\s+/)[0])
      .filter(Boolean);

  it("find the screens to check", () => {
    expect(Object.keys(screens).length).toBeGreaterThan(20);
  });

  it("draw an action icon only through the registry", () => {
    const action = new Set<unknown>(Object.values(ACTION_ICONS));
    const offenders = Object.entries(screens).flatMap(([path, source]) =>
      importedIcons(source)
        .filter((name) =>
          action.has((lucide as unknown as Record<string, unknown>)[name]),
        )
        .map((name) => `${path}: ${name}`),
    );
    expect(offenders).toEqual([]);
  });

  it("keep no native title tooltip on a control (the tooltip component names it)", () => {
    const offenders = Object.entries(screens)
      .filter(([, source]) =>
        /<(Button|IconAction)\b[^>]*\btitle=/s.test(source),
      )
      .map(([path]) => path);
    expect(offenders).toEqual([]);
  });
});

// UX-IconActions-2: "1 action = 1 button = 1 icon". A button or a link-button
// whose content is text (or a translation call) is an action drawn as text:
// it must be an `IconAction`, `IconActionLink` or `IconMenuTrigger` instead.
const CONTROL_TAGS = new Set([
  "Button",
  "button",
  "a",
  "Link",
  "LinkBase",
  "DrawerClose",
  "DialogClose",
  "SheetClose",
  "AlertDialogAction",
  "AlertDialogCancel",
]);

/** Control elements of a source file whose content holds text or a translation. */
const textControls = (path: string, source: string): string[] => {
  const file = ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const hasText = (node: ts.Node): boolean => {
    // An icon button may carry its name in an sr-only span: that is not text.
    if (
      ts.isJsxElement(node) &&
      /sr-only/.test(node.openingElement.getText(file))
    )
      return false;
    if (ts.isJsxText(node)) return node.text.trim() !== "";
    if (ts.isJsxExpression(node) && node.expression) {
      const code = node.expression.getText(file);
      if (/\b(translate|t)\(|\blabel\b|Label\b/.test(code)) return true;
    }
    if (
      (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) &&
      /^(Translate|FieldTitle)$/.test(
        ts.isJsxElement(node)
          ? node.openingElement.tagName.getText(file)
          : node.tagName.getText(file),
      )
    )
      return true;
    return ts.forEachChild(node, hasText) ?? false;
  };
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxElement(node)) {
      const tag = node.openingElement.tagName.getText(file);
      if (CONTROL_TAGS.has(tag) && node.children.some(hasText))
        found.push(node.getText(file));
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
};

/**
 * The text controls that stay text, each with the reason. `contains` is a
 * fragment of the element's source; an entry that matches nothing fails, so
 * this list cannot go stale.
 */
const TEXT_CONTROL_EXCEPTIONS: {
  file: string;
  contains: string;
  why: string;
}[] = [
  // Confirmation dialog: both choices are text, so the user reads the consequence (leave and lose changes).
  {
    file: "EditSheet.tsx",
    contains: "crm.edit_sheet.cancel",
    why: "discard confirmation: text names the choice",
  },
  {
    file: "EditSheet.tsx",
    contains: "crm.edit_sheet.discard",
    why: "discard confirmation: text names the choice",
  },
  // Tag deletion dialog: both choices are text, so the user reads the consequence.
  {
    file: "tags/DeleteTagDialog.tsx",
    contains: "ra.action.cancel",
    why: "delete confirmation: text names the choice",
  },
  {
    file: "tags/DeleteTagDialog.tsx",
    contains: "resources.tags.confirm_delete_action",
    why: "delete confirmation: text names the choice",
  },
  // "View all" links: a destination (the full list), not an action.
  {
    file: "dashboard/Cockpit.tsx",
    contains: "crm.home.cockpit.view_all",
    why: "link to the full list of tasks",
  },
  {
    file: "dashboard/CockpitDeals.tsx",
    contains: "crm.home.cockpit.view_all",
    why: "link to the full list of deals",
  },
  {
    file: "tasks/TasksListByDueDate.tsx",
    contains: "crm.common.view_all",
    why: "link to the full list of tasks",
  },
  // Breadcrumbs and navigation: a place name is a destination, not an action.
  { file: "admin/create.tsx", contains: "listLabel", why: "breadcrumb link" },
  {
    file: "admin/create.tsx",
    contains: "ra.page.dashboard",
    why: "breadcrumb link",
  },
  { file: "admin/edit.tsx", contains: "listLabel", why: "breadcrumb link" },
  {
    file: "admin/edit.tsx",
    contains: "ra.page.dashboard",
    why: "breadcrumb link",
  },
  { file: "admin/show.tsx", contains: "listLabel", why: "breadcrumb link" },
  {
    file: "admin/show.tsx",
    contains: "ra.page.dashboard",
    why: "breadcrumb link",
  },
  {
    file: "admin/list.tsx",
    contains: "ra.page.dashboard",
    why: "breadcrumb link",
  },
  {
    file: "companies/CompanyShow.tsx",
    contains: "forcedCaseName",
    why: "the title of the screen, a link to the list",
  },
  {
    file: "notes/NoteShowPage.tsx",
    contains: "/contacts/${contactId}/show",
    why: "the title of the screen, a link to the contact",
  },
  {
    file: "contacts/ContactsViews.tsx",
    contains: "className={tabClass}",
    why: "the two views of the contact list, tabs that name a view, not actions",
  },
  {
    file: "layout/Sidebar.tsx",
    contains: "data-nav-id",
    why: "navigation entry (icon and name), not an action",
  },
  {
    file: "layout/Sidebar.tsx",
    contains: "setOpen((value) => !value)",
    why: "disclosure heading of a navigation group (aria-expanded): its text names the group, it is not an action",
  },
  {
    file: "layout/Sidebar.tsx",
    contains: 'to="/"',
    why: "brand link to the home page, not an action",
  },
  {
    file: "dashboard/Cockpit.tsx",
    contains: "calendar?date=",
    why: "navigation row of the cockpit (label and count) opening the screen it counts, not an action",
  },
  {
    file: "dashboard/Cockpit.tsx",
    contains: 'to="/mail"',
    why: "navigation row of the cockpit (label and count) opening the screen it counts, not an action",
  },
  {
    file: "layout/MobileTabBar.tsx",
    contains: "data-tab-id={id}",
    why: "tab bar destination (icon and name), not an action",
  },
  {
    file: "layout/MobileTabBar.tsx",
    contains: 'data-tab-id="more"',
    why: "tab that opens the sheet of destinations (icon and name)",
  },
  {
    file: "layout/MobileTabBar.tsx",
    contains: "data-nav-id",
    why: "navigation row of the sheet (icon and name), not an action",
  },
  {
    file: "layout/Layout.tsx",
    contains: "#main-content",
    why: "skip link: text by design, visible on keyboard focus",
  },
  // Titles, tabs and selectable rows: a choice among values or records.
  {
    file: "calendar/views/CalendarModule.tsx",
    contains: "setView(name)",
    why: "view tabs (day, week, month)",
  },
  {
    file: "companies/CompanyTable.tsx",
    contains: "setSort(",
    why: "column header: its title is the text",
  },
  {
    file: "companies/CompanyTable.tsx",
    contains: 'type: "show"',
    why: "table row: the company name opens the record",
  },
  {
    file: "calendar/invitations/PendingInvitations.tsx",
    contains: "onOpen(invitation.eventId)",
    why: "list row: the invitation title opens the event detail",
  },
  {
    file: "contacts/ContactGridCell.tsx",
    contains: "/contacts/${contact.id}/show",
    why: "grid cell: the contact name opens the record",
  },
  {
    file: "contacts/ContactListContent.tsx",
    contains: "/contacts/${contact.id}/show",
    why: "list row: the contact opens the record",
  },
  {
    file: "contacts/EditableCell.tsx",
    contains: "cursor-text",
    why: "grid cell showing a value, edited in place",
  },
  {
    file: "notes/NotesIteratorMobile.tsx",
    contains: "notes/${note.id}",
    why: "list row: the note opens the record",
  },
  {
    file: "settings/RulesPanel.tsx",
    contains: "open(filter)",
    why: "list row: the rule name opens the rule",
  },
  {
    file: "system/ReportsPanel.tsx",
    contains: "setPicked(r.id)",
    why: "list row: the report name picks the report",
  },
  {
    file: "mail/folders/FolderTree.tsx",
    contains: "onSelect(folder.id)",
    why: "list row: the folder name picks the folder",
  },
  {
    file: "mail/folders/AccountsNav.tsx",
    contains: "onClick={onUnified}",
    why: "navigation entry: the unified inbox is a place, not an action",
  },
  // Filter value chips: a choice of value, not an action.
  {
    file: "admin/toggle-filter-button.tsx",
    contains: "isSelected",
    why: "filter value chip",
  },
  {
    file: "ActiveFilterButton.tsx",
    contains: "handleClick",
    why: "filter value chip",
  },
  // Links inside a sentence or a value shown as a link.
  {
    file: "calendar/views/CalendarModule.tsx",
    contains: "/devices",
    why: "link inside a sentence",
  },
  {
    file: "deals/DealEmpty.tsx",
    contains: "add_first",
    why: "link inside a sentence",
  },
  {
    file: "ImportPage.tsx",
    contains: "sample_link",
    why: "link inside a sentence",
  },
  {
    file: "companies/CompanyAside.tsx",
    contains: "linkedin_url",
    why: "a value shown as an external link",
  },
  {
    file: "contacts/ContactPersonalInfo.tsx",
    contains: "linkedin_url",
    why: "a value shown as an external link",
  },
  {
    file: "hub/panel/DealsSection.tsx",
    contains: "/deals/",
    why: "a deal of the contact listed as a link to its page",
  },
  {
    file: "admin/not-found.tsx",
    contains: "inline-flex min-h-11",
    why: "page navigation links of the 404 page (Contacts, Affaires, Accueil), not actions",
  },
  // Developer pages of the admin kit, English only, never part of the CRM screens.
  {
    file: "admin/error.tsx",
    contains: "href=",
    why: "links of the error page of the admin kit",
  },
  {
    file: "admin/ready.tsx",
    contains: "href=",
    why: "starter page of the admin kit",
  },
  // Settings: the section list is a choice among sections (aria-current), not an action.
  {
    file: "settings/ReglagesPage.tsx",
    contains: "onTab(value, !isMobile)",
    why: "section row of the settings list: picks the section shown (tab), not an action",
  },
  {
    file: "settings/ReglagesPage.tsx",
    contains: "to={importTo}",
    why: "navigation row of the settings list: leads to the import sub-page",
  },
  {
    file: "settings/ReglagesPage.tsx",
    contains: "onClick={install.run}",
    why: "install row of the settings list: a labelled entry beside the sections, hidden unless the app is installable",
  },
  // Tags: the count is a value, and the link opens the contacts filtered by the tag.
  {
    file: "tags/TagsPage.tsx",
    contains: "resources.tags.usage",
    why: "contact count of the tag shown as a link to the filtered list, not an action",
  },
];

describe("no action drawn as a text button", () => {
  it("finds no <Button>, <button> or link-button holding text outside the exceptions", () => {
    const offenders = Object.entries(screens).flatMap(([path, source]) =>
      textControls(path, source)
        .filter(
          (element) =>
            !TEXT_CONTROL_EXCEPTIONS.some(
              (entry) =>
                path.endsWith(entry.file) && element.includes(entry.contains),
            ),
        )
        .map(
          (element) => `${path}: ${element.replace(/\s+/g, " ").slice(0, 150)}`,
        ),
    );
    expect(offenders).toEqual([]);
  });

  it("keeps every exception alive and explained", () => {
    const stale = TEXT_CONTROL_EXCEPTIONS.filter(
      (entry) =>
        entry.why.trim() === "" ||
        !Object.entries(screens).some(
          ([path, source]) =>
            path.endsWith(entry.file) &&
            textControls(path, source).some((element) =>
              element.includes(entry.contains),
            ),
        ),
    ).map((entry) => `${entry.file}: ${entry.contains}`);
    expect(stale).toEqual([]);
  });

  it("catches a text button (guards the scanner itself)", () => {
    expect(
      textControls("x.tsx", `const a = <Button>{translate("k")}</Button>;`),
    ).toHaveLength(1);
    expect(
      textControls("x.tsx", `const a = <Link to="/">Home</Link>;`),
    ).toHaveLength(1);
    expect(
      textControls("x.tsx", `const a = <Button><Icon /></Button>;`),
    ).toHaveLength(0);
  });
});

// UX-IconActions-1: "1 action = 1 button = 1 icon". A control drawn with no
// content (no text, no element) is an action with no icon at all. A control
// passed through a `render` prop draws the element of that prop, so its content
// is the content of the owner (or the rendered element itself, e.g. an IconAction).
const renderedElement = (
  element: ts.JsxOpeningLikeElement,
): ts.JsxElement | ts.JsxSelfClosingElement | undefined => {
  const attribute = element.attributes.properties.find(
    (prop): prop is ts.JsxAttribute =>
      ts.isJsxAttribute(prop) && prop.name.getText() === "render",
  );
  const value = attribute?.initializer;
  if (!value || !ts.isJsxExpression(value) || !value.expression)
    return undefined;
  const expression = value.expression;
  return ts.isJsxElement(expression) || ts.isJsxSelfClosingElement(expression)
    ? expression
    : undefined;
};

/** True for the element handed to a `render` prop (its owner judges it). */
const isRenderedChild = (node: ts.Node): boolean =>
  ts.isJsxExpression(node.parent) &&
  ts.isJsxAttribute(node.parent.parent) &&
  node.parent.parent.name.getText() === "render";

const iconlessControls = (path: string, source: string): string[] => {
  const file = ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const carriesContent = (node: ts.Node): boolean =>
    ts.isJsxElement(node) ||
    ts.isJsxSelfClosingElement(node) ||
    ts.isJsxFragment(node) ||
    (ts.isJsxExpression(node) && node.expression !== undefined) ||
    (ts.isJsxText(node) && node.text.trim() !== "");
  const tagOf = (node: ts.JsxElement | ts.JsxSelfClosingElement): string =>
    ts.isJsxElement(node)
      ? node.openingElement.tagName.getText(file)
      : node.tagName.getText(file);
  const hasContent = (
    node: ts.JsxElement | ts.JsxSelfClosingElement,
  ): boolean => ts.isJsxElement(node) && node.children.some(carriesContent);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const opening = ts.isJsxElement(node) ? node.openingElement : node;
      const rendered = renderedElement(opening);
      if (rendered) {
        // The rendered control is judged with its owner; a rendered component
        // (IconAction, a row, ...) carries its own icon.
        if (
          CONTROL_TAGS.has(tagOf(rendered)) &&
          !hasContent(node) &&
          !hasContent(rendered)
        )
          found.push(rendered.getText(file));
      } else if (
        !isRenderedChild(node) &&
        CONTROL_TAGS.has(tagOf(node)) &&
        !hasContent(node)
      ) {
        found.push(node.getText(file));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
};

describe("every control drawn without text carries an icon", () => {
  it("finds no empty button or link-button in the converted screens", () => {
    const offenders = Object.entries(screens).flatMap(([path, source]) =>
      iconlessControls(path, source).map(
        (element) => `${path}: ${element.replace(/\s+/g, " ").slice(0, 150)}`,
      ),
    );
    expect(offenders).toEqual([]);
  });

  it("catches an empty button and accepts one holding an icon (guards the scanner itself)", () => {
    expect(
      iconlessControls("x.tsx", `const a = <Button aria-label="x" />;`),
    ).toHaveLength(1);
    expect(
      iconlessControls("x.tsx", `const a = <Button aria-label="x"></Button>;`),
    ).toHaveLength(1);
    expect(
      iconlessControls(
        "x.tsx",
        `const a = <Button aria-label="x"><Icon /></Button>;`,
      ),
    ).toHaveLength(0);
    expect(
      iconlessControls(
        "x.tsx",
        `const a = <Trigger render={<Button aria-label="x" />}><Icon /></Trigger>;`,
      ),
    ).toHaveLength(0);
    expect(
      iconlessControls(
        "x.tsx",
        `const a = <Trigger render={<Button aria-label="x" />} />;`,
      ),
    ).toHaveLength(1);
  });
});

// A control drawn by an icon alone has no visible text: its accessible name
// must come from a translated `aria-label` / `aria-labelledby` or an sr-only
// span, never from a hardcoded string (the interface is translated).
/** Icon-only controls with no translated accessible name. */
const unnamedIconControls = (path: string, source: string): string[] => {
  const file = ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const isElement = (
    node: ts.Node,
  ): node is ts.JsxElement | ts.JsxSelfClosingElement =>
    ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node);
  const openingOf = (node: ts.JsxElement | ts.JsxSelfClosingElement) =>
    ts.isJsxElement(node) ? node.openingElement : node;
  const tagOf = (node: ts.JsxElement | ts.JsxSelfClosingElement) =>
    openingOf(node).tagName.getText(file);
  const attrOf = (
    node: ts.JsxElement | ts.JsxSelfClosingElement,
    name: string,
  ) =>
    openingOf(node).attributes.properties.find(
      (prop): prop is ts.JsxAttribute =>
        ts.isJsxAttribute(prop) && prop.name.getText(file) === name,
    );
  // A name is translated when it is a computed expression, not a string literal.
  const isTranslated = (attribute: ts.JsxAttribute | undefined): boolean => {
    const value = attribute?.initializer;
    if (!value) return false;
    if (ts.isStringLiteral(value)) return false;
    return !(
      ts.isJsxExpression(value) &&
      value.expression !== undefined &&
      ts.isStringLiteralLike(value.expression)
    );
  };
  const hasTranslatedSrOnly = (node: ts.Node): boolean => {
    if (
      ts.isJsxElement(node) &&
      /sr-only/.test(node.openingElement.getText(file))
    )
      return node.children.some(
        (child) =>
          ts.isJsxExpression(child) &&
          child.expression !== undefined &&
          !ts.isStringLiteralLike(child.expression),
      );
    return ts.forEachChild(node, hasTranslatedSrOnly) ?? false;
  };
  const isSrOnly = (node: ts.Node): boolean =>
    ts.isJsxElement(node) && /sr-only/.test(node.openingElement.getText(file));
  // Anything visible other than an icon element: text or a computed value.
  const hasVisibleText = (node: ts.Node): boolean => {
    if (isSrOnly(node)) return false;
    if (ts.isJsxText(node)) return node.text.trim() !== "";
    if (ts.isJsxExpression(node) && node.expression) return true;
    return ts.forEachChild(node, hasVisibleText) ?? false;
  };
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (isElement(node) && !isRenderedChild(node)) {
      const rendered = renderedElement(openingOf(node));
      const control = rendered ?? node;
      const owners = rendered ? [node, rendered] : [node];
      const iconOnly =
        CONTROL_TAGS.has(tagOf(control)) &&
        !owners.some(
          (owner) =>
            ts.isJsxElement(owner) && owner.children.some(hasVisibleText),
        ) &&
        owners.some(
          (owner) =>
            ts.isJsxElement(owner) &&
            owner.children.some(
              (child) => isElement(child) && !isSrOnly(child),
            ),
        );
      const named = owners.some(
        (owner) =>
          isTranslated(attrOf(owner, "aria-label")) ||
          attrOf(owner, "aria-labelledby") !== undefined ||
          hasTranslatedSrOnly(owner),
      );
      if (iconOnly && !named) found.push(control.getText(file));
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
};

/**
 * Icon-only controls whose name is supplied elsewhere, each with the reason.
 * An entry that matches nothing fails, so this list cannot go stale.
 */
const UNNAMED_ICON_EXCEPTIONS: {
  file: string;
  contains: string;
  why: string;
}[] = [];

describe("every icon-only control has a translated accessible name", () => {
  it("finds no icon button without a translated name in the screens, search, pwa and ui", () => {
    const offenders = Object.entries(namedScreens).flatMap(([path, source]) =>
      unnamedIconControls(path, source)
        .filter(
          (element) =>
            !UNNAMED_ICON_EXCEPTIONS.some(
              (entry) =>
                path.endsWith(entry.file) && element.includes(entry.contains),
            ),
        )
        .map(
          (element) => `${path}: ${element.replace(/\s+/g, " ").slice(0, 150)}`,
        ),
    );
    expect(offenders).toEqual([]);
  });

  it("keeps every exception alive and explained", () => {
    const stale = UNNAMED_ICON_EXCEPTIONS.filter(
      (entry) =>
        entry.why.trim() === "" ||
        !Object.entries(namedScreens).some(
          ([path, source]) =>
            path.endsWith(entry.file) &&
            unnamedIconControls(path, source).some((element) =>
              element.includes(entry.contains),
            ),
        ),
    ).map((entry) => `${entry.file}: ${entry.contains}`);
    expect(stale).toEqual([]);
  });

  it("catches an unnamed or hardcoded-name icon button (guards the scanner itself)", () => {
    expect(
      unnamedIconControls("x.tsx", `const a = <Button><Icon /></Button>;`),
    ).toHaveLength(1);
    expect(
      unnamedIconControls(
        "x.tsx",
        `const a = <Button aria-label="Close"><Icon /></Button>;`,
      ),
    ).toHaveLength(1);
    expect(
      unnamedIconControls(
        "x.tsx",
        `const a = <Button><Icon /><span className="sr-only">Close</span></Button>;`,
      ),
    ).toHaveLength(1);
    expect(
      unnamedIconControls(
        "x.tsx",
        `const a = <Trigger render={<Button />}><Icon /></Trigger>;`,
      ),
    ).toHaveLength(1);
    expect(
      unnamedIconControls(
        "x.tsx",
        `const a = <Button aria-label={translate("k")}><Icon /></Button>;`,
      ),
    ).toHaveLength(0);
    expect(
      unnamedIconControls(
        "x.tsx",
        `const a = <Button><Icon /><span className="sr-only">{translate("k")}</span></Button>;`,
      ),
    ).toHaveLength(0);
    expect(
      unnamedIconControls(
        "x.tsx",
        `const a = <Button>{translate("k")}</Button>;`,
      ),
    ).toHaveLength(0);
  });
});
