import { Plug } from "lucide-react";
import { useTranslate } from "ra-core";
import { useState } from "react";

import { IconChip } from "../settings/Tile";
import { IconAction } from "../misc/IconAction";
import type { AccessInfo } from "./aiAccessApi";
import { copyText } from "./copyText";

type Row = { id: string; label: string; value: string };

/** The addresses an AI needs to connect: the MCP address and the API address. */
export const ConnectBlock = ({ info }: { info: AccessInfo | undefined }) => {
  const translate = useTranslate();
  const t = (key: string) => translate(`crm.ai_access.${key}`);
  const [copied, setCopied] = useState<string>();

  const rows: Row[] = info?.apiUrl
    ? [
        {
          id: "mcp",
          label: t("mcp_address"),
          value: info.mcpUrl ?? `${info.apiUrl}/mcp`,
        },
        { id: "api", label: t("api_address"), value: `${info.apiUrl}/api` },
        {
          id: "openapi",
          label: t("openapi_address"),
          value: `${info.apiUrl}/openapi.json`,
        },
      ]
    : [];

  return (
    <section
      aria-label={t("connect_title")}
      className="flex flex-col gap-3"
      data-testid="connect-block"
    >
      <div className="flex items-center gap-3">
        <IconChip icon={Plug} />
        <div className="min-w-0">
          <h2 className="text-base font-semibold">{t("connect_title")}</h2>
          <p className="text-sm text-muted-foreground">{t("connect_oauth")}</p>
        </div>
      </div>
      {info && rows.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {t("api_address_missing")}
        </p>
      )}
      <ul className="flex flex-col">
        {rows.map((row) => (
          <li
            key={row.id}
            className="flex items-center gap-3 border-b border-border/60 py-2 last:border-b-0"
          >
            <div className="flex min-w-0 grow flex-col">
              <span className="text-xs font-semibold">{row.label}</span>
              <span
                data-testid={`address-${row.id}`}
                className="font-mono text-[12.5px] break-all"
              >
                {row.value}
              </span>
            </div>
            <IconAction
              action={copied === row.id ? "copied" : "copy"}
              variant="outline"
              label={`${copied === row.id ? t("copied") : t("copy")} : ${row.label}`}
              type="button"
              onClick={async () =>
                setCopied((await copyText(row.value)) ? row.id : undefined)
              }
            />
          </li>
        ))}
      </ul>
    </section>
  );
};
