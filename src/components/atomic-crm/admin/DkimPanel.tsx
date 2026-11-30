import { useState } from "react";
import { useTranslate } from "ra-core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { useAdminApi, type AdminDomain } from "./adminApi";

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** DKIM keys of one domain: generate, show the DNS record to publish, delete. */
export const DkimPanel = ({ domain }: { domain: AdminDomain }) => {
  const translate = useTranslate();
  const api = useAdminApi();
  const queryClient = useQueryClient();
  const queryKey = ["admin", "dkim", domain.id];
  const keys = useQuery({ queryKey, queryFn: () => api.listDkim(domain.id) });
  const [algorithm, setAlgorithm] = useState<"rsa" | "ed25519">("rsa");
  const [selector, setSelector] = useState("");
  const refresh = () => queryClient.invalidateQueries({ queryKey });
  const generate = useMutation({
    mutationFn: () =>
      api.createDkim(domain.id, {
        algorithm,
        ...(selector.trim() ? { selector: selector.trim() } : {}),
      }),
    onSuccess: () => {
      setSelector("");
      return refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (keyId: string) => api.deleteDkim(domain.id, keyId),
    onSuccess: refresh,
  });
  const error = keys.error ?? generate.error ?? remove.error;

  return (
    <section
      aria-label={translate("crm.admin.dkim.title", { domain: domain.name })}
      className="flex flex-col gap-3 py-3"
    >
      <h3 className="text-sm font-medium">
        {translate("crm.admin.dkim.title", { domain: domain.name })}
      </h3>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {messageOf(error)}
        </p>
      ) : null}
      {keys.data?.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {translate("crm.admin.dkim.empty")}
        </p>
      ) : null}
      <ul className="flex flex-col divide-y">
        {keys.data?.map((key) => (
          <li key={key.id} className="flex flex-col gap-2 py-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm">
                {key.selector}{" "}
                <span className="text-muted-foreground">
                  {key.algorithm === "Dkim1Ed25519Sha256" ? "Ed25519" : "RSA"}
                </span>
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={translate("crm.admin.dkim.delete_named", {
                  selector: key.selector,
                })}
                onClick={() => remove.mutate(key.id)}
              >
                {translate("crm.admin.delete")}
              </Button>
            </div>
            {key.dnsRecord ? (
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">
                  {translate("crm.admin.dkim.dns_record")}
                </span>
                <code className="break-all text-xs select-all">
                  {key.dnsRecord.text}
                </code>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          generate.mutate();
        }}
      >
        <label className="flex flex-col gap-1 text-sm">
          {translate("crm.admin.dkim.algorithm")}
          <select
            className="h-9 rounded-md border bg-transparent px-2 text-sm"
            value={algorithm}
            onChange={(e) => setAlgorithm(e.target.value as "rsa" | "ed25519")}
          >
            <option value="rsa">RSA</option>
            <option value="ed25519">Ed25519</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {translate("crm.admin.dkim.selector")}
          <Input
            value={selector}
            placeholder={translate("crm.admin.dkim.selector_placeholder")}
            onChange={(e) => setSelector(e.target.value)}
          />
        </label>
        <Button type="submit" disabled={generate.isPending}>
          {translate("crm.admin.dkim.generate")}
        </Button>
      </form>
    </section>
  );
};
