import type { ElementType, ReactNode } from "react";
import { useTranslate } from "ra-core";
import { Link } from "react-router";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export type PageHeaderCrumb = { label: string; to?: string };

/**
 * The one header of a detail page (contact, company, deal): breadcrumb, then
 * avatar, a single heading, optional meta, and the actions on the right. The
 * last crumb is the current page. A long title is cut to one line; its full
 * text is in a tooltip that opens on hover and on keyboard focus.
 *
 * `heading` is the element of the title: `h1` on a page, a `DialogTitle` inside
 * a dialog (a dialog never holds an h1).
 */
export const PageHeader = ({
  crumbs,
  title,
  heading: Heading = "h1",
  leading,
  meta,
  actions,
  className,
}: {
  crumbs: PageHeaderCrumb[];
  title: string;
  heading?: ElementType;
  leading?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) => {
  const translate = useTranslate();
  return (
    <header
      data-slot="page-header"
      className={`flex min-w-0 flex-col gap-2 ${className ?? ""}`}
    >
      <Breadcrumb aria-label={translate("crm.common.breadcrumb")}>
        <BreadcrumbList>
          {crumbs.map((crumb, index) => {
            const isLast = index === crumbs.length - 1;
            return (
              <BreadcrumbItem key={`${index}-${crumb.label}`}>
                {isLast || !crumb.to ? (
                  <BreadcrumbPage className="max-w-[40ch] truncate max-md:inline-flex max-md:min-h-11 max-md:items-center">
                    {crumb.label}
                  </BreadcrumbPage>
                ) : (
                  <BreadcrumbLink
                    className="max-md:inline-flex max-md:min-h-11 max-md:items-center"
                    render={<Link to={crumb.to} />}
                  >
                    {crumb.label}
                  </BreadcrumbLink>
                )}
                {isLast ? null : <BreadcrumbSeparator />}
              </BreadcrumbItem>
            );
          })}
        </BreadcrumbList>
      </Breadcrumb>
      <div
        data-slot="page-header-row"
        className="flex flex-wrap items-center gap-4"
      >
        {leading}
        <div className="min-w-0 flex-1">
          <Heading className="min-w-0 text-xl leading-tight font-semibold tracking-tight md:text-2xl">
            <Tooltip>
              <TooltipTrigger
                render={
                  <span
                    data-page-header-title=""
                    tabIndex={0}
                    className="block truncate rounded-sm max-md:py-2.5"
                  />
                }
              >
                {title}
              </TooltipTrigger>
              <TooltipContent className="max-w-sm break-words">
                {title}
              </TooltipContent>
            </Tooltip>
          </Heading>
          {meta}
        </div>
        {actions ? (
          <div
            data-slot="page-header-actions"
            className="flex flex-wrap items-center gap-2"
          >
            {actions}
          </div>
        ) : null}
      </div>
    </header>
  );
};
