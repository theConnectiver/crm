import { useState } from "react";
import { useTranslate } from "ra-core";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useAccountsApi } from "./accountsApi";
import type { AdminDomain } from "./adminApi";
import {
  AdminCreateSheet,
  ChoiceSelect,
  FieldBlock,
  MIN_PASSWORD,
  PasswordHint,
  RequiredHint,
  TextField,
} from "./serverUi";
import { KEYS } from "./useServerData";

const GB = 1024 ** 3;

/**
 * The create-account sheet: username, domain, optional quota, initial password.
 * The password is typed here by the super-admin and goes to the server once;
 * closing the sheet clears every field.
 */
export const AccountCreateSheet = ({
  open,
  onOpenChange,
  domains,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  domains: AdminDomain[];
}) => {
  const translate = useTranslate();
  const api = useAccountsApi();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [domainId, setDomainId] = useState("");
  const [quota, setQuota] = useState("");
  const [password, setPassword] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const chosenDomain = domainId || domains[0]?.id || "";
  const nameMissing = name.trim() === "";
  const domainMissing = chosenDomain === "";
  const passwordMissing = password.length < MIN_PASSWORD;

  const reset = () => {
    setName("");
    setDomainId("");
    setQuota("");
    setPassword("");
    setSubmitted(false);
  };
  const create = useMutation({
    mutationFn: () =>
      api.create({
        name: name.trim(),
        domainId: chosenDomain,
        password,
        ...(quota.trim() && Number(quota) > 0
          ? { quotaBytes: Math.round(Number(quota) * GB) }
          : {}),
      }),
    onSuccess: () => {
      reset();
      onOpenChange(false);
      return queryClient.invalidateQueries({ queryKey: KEYS.accounts });
    },
  });
  const handleOpenChange = (next: boolean) => {
    if (!next) {
      reset();
      create.reset();
    }
    onOpenChange(next);
  };
  const submit = () => {
    setSubmitted(true);
    if (nameMissing || domainMissing || passwordMissing) return;
    create.mutate();
  };

  return (
    <AdminCreateSheet
      open={open}
      onOpenChange={handleOpenChange}
      title={translate("crm.admin.accounts.sheet_title")}
      error={create.error}
      pending={create.isPending}
      onSubmit={submit}
    >
      <FieldBlock
        label={translate("crm.admin.accounts.name")}
        hint={<RequiredHint show={submitted && nameMissing} />}
      >
        <TextField
          data-autofocus
          autoComplete="off"
          aria-invalid={submitted && nameMissing}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </FieldBlock>
      <ChoiceSelect
        label={translate("crm.admin.accounts.domain")}
        value={chosenDomain}
        options={domains.map((d) => ({ value: d.id, label: d.name }))}
        onValueChange={setDomainId}
        hint={<RequiredHint show={submitted && domainMissing} />}
      />
      <FieldBlock label={translate("crm.admin.accounts.quota")}>
        <TextField
          type="number"
          min="0"
          value={quota}
          onChange={(e) => setQuota(e.target.value)}
        />
      </FieldBlock>
      <FieldBlock
        label={translate("crm.admin.accounts.initial_password")}
        hint={
          <>
            <RequiredHint show={submitted && password === ""} />
            <PasswordHint value={password} />
          </>
        }
      >
        <TextField
          type="password"
          autoComplete="new-password"
          aria-invalid={submitted && passwordMissing}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </FieldBlock>
    </AdminCreateSheet>
  );
};
