import { useTranslate } from "ra-core";
import { useCallback, useEffect, useState } from "react";
import { Link, Route, Routes, useNavigate, useParams } from "react-router";
import { useIsSuperAdmin } from "../admin";
import { PageShell } from "../layout/PageShell";
import { IconAction, IconActionLink } from "../misc/IconAction";
import { ObjectDefinitionForm } from "./ObjectDefinitionForm";
import { RecordForm } from "./RecordForm";
import {
  LINK_ROUTES,
  createObjectsApi,
  type CustomObject,
  type CustomRecord,
  type ObjectsApi,
} from "./objectsApi";

const defaultApi = createObjectsApi();
const row =
  "flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm";
const useLoaded = <T,>(load: () => Promise<T>, deps: unknown[]) => {
  const [value, setValue] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(() => {
    load()
      .then((v) => {
        setValue(v);
        setFailed(false);
      })
      .catch(() => setFailed(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(reload, [reload]);
  return { value, failed, reload };
};

const Title = ({ children }: { children: string }) => (
  <h1 className="py-4 text-xl font-semibold">{children}</h1>
);
const LoadError = () => {
  const translate = useTranslate();
  return (
    <p role="alert" className="text-sm text-destructive">
      {translate("crm.objects.load_error")}
    </p>
  );
};

/** The objects of the CRM; the super-admin defines, edits and deletes them here. */
const ObjectsIndex = ({ api }: { api: ObjectsApi }) => {
  const translate = useTranslate();
  const isAdmin = useIsSuperAdmin();
  const { value: objects, failed, reload } = useLoaded(() => api.list(), [api]);
  const [editing, setEditing] = useState<CustomObject | "new" | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  return (
    <PageShell className="max-md:[&_button]:min-h-[44px]">
      <div className="flex items-center justify-between">
        <Title>{translate("crm.objects.title")}</Title>
        {isAdmin && !editing && (
          <IconAction
            action="add"
            label={translate("crm.objects.new_object")}
            onClick={() => setEditing("new")}
          />
        )}
      </div>
      {failed && <LoadError />}
      {editing && (
        <ObjectDefinitionForm
          existing={editing === "new" ? undefined : editing}
          onCancel={() => setEditing(null)}
          onSubmit={async (input) => {
            if (editing === "new") await api.create(input);
            else await api.update(editing.key, input);
            setEditing(null);
            reload();
          }}
        />
      )}
      {objects?.length === 0 && !editing && (
        <p className="text-sm text-muted-foreground">
          {translate("crm.objects.empty")}
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {objects?.map((o) => (
          <li key={o.key} className={row}>
            <Link
              to={`/objects/${o.key}`}
              className="flex min-h-[44px] flex-1 items-center"
            >
              <strong>{o.label_plural}</strong>
              <span className="ml-2 text-muted-foreground">
                {translate("crm.objects.count", {
                  smart_count: o.record_count,
                })}
              </span>
            </Link>
            {isAdmin &&
              (confirming === o.key ? (
                <span className="flex items-center gap-1">
                  <span role="alert" className="text-destructive">
                    {translate("crm.objects.confirm_delete", {
                      smart_count: o.record_count,
                    })}
                  </span>
                  <IconAction
                    action="trash"
                    tone="destructive"
                    label={translate("crm.objects.confirm")}
                    onClick={async () => {
                      await api.remove(o.key);
                      setConfirming(null);
                      reload();
                    }}
                  />
                  <IconAction
                    action="cancel"
                    label={translate("crm.objects.cancel")}
                    onClick={() => setConfirming(null)}
                  />
                </span>
              ) : (
                <span className="flex">
                  <IconAction
                    action="edit"
                    label={translate("crm.objects.edit_object")}
                    onClick={() => setEditing(o)}
                  />
                  <IconAction
                    action="trash"
                    tone="destructive"
                    label={translate("crm.objects.delete_object")}
                    onClick={() => setConfirming(o.key)}
                  />
                </span>
              ))}
          </li>
        ))}
      </ul>
    </PageShell>
  );
};

const ObjectList = ({ api }: { api: ObjectsApi }) => {
  const translate = useTranslate();
  const { key = "" } = useParams();
  const [q, setQ] = useState("");
  const obj = useLoaded(() => api.list(), [api]);
  const recs = useLoaded(() => api.records(key, q), [api, key, q]);
  const object = obj.value?.find((o) => o.key === key);
  return (
    <PageShell className="max-md:[&_button]:min-h-[44px]">
      <div className="flex items-center justify-between">
        <Title>{object?.label_plural ?? ""}</Title>
        <IconActionLink
          action="add"
          label={translate("crm.objects.new_record")}
          to={`/objects/${key}/new`}
        />
      </div>
      <input
        type="search"
        aria-label={translate("crm.objects.search")}
        placeholder={translate("crm.objects.search")}
        className="mb-3 h-10 w-full rounded-md border border-border bg-background px-2 text-sm max-md:h-11"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {(obj.failed || recs.failed) && <LoadError />}
      {recs.value?.items.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {translate("crm.objects.no_records")}
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {recs.value?.items.map((r) => (
          <li key={r.id} className={row}>
            <Link
              to={`/objects/${key}/${r.id}`}
              className="flex min-h-[44px] flex-1 items-center"
            >
              {r.title || `#${r.id}`}
            </Link>
          </li>
        ))}
      </ul>
    </PageShell>
  );
};

const ObjectShow = ({ api }: { api: ObjectsApi }) => {
  const translate = useTranslate();
  const navigate = useNavigate();
  const { key = "", id = "" } = useParams();
  const obj = useLoaded(() => api.list(), [api]);
  const rec = useLoaded(() => api.record(key, Number(id)), [api, key, id]);
  const object = obj.value?.find((o) => o.key === key);
  const record = rec.value;
  const [confirming, setConfirming] = useState(false);
  const show = (o: CustomObject, r: CustomRecord) =>
    o.fields.map((f) => {
      const v = r.data[f.key];
      return (
        <div key={f.key} className="flex flex-col">
          <dt className="text-xs text-muted-foreground">{f.label}</dt>
          <dd className="text-sm">
            {v === null || v === undefined || v === "" ? (
              "—"
            ) : f.type === "link" ? (
              <Link
                className="underline"
                to={`/${LINK_ROUTES[f.target!]}/${String(v)}/show`}
              >
                {translate(`crm.objects.targets.${f.target}`)} #{String(v)}
              </Link>
            ) : (
              String(v)
            )}
          </dd>
        </div>
      );
    });
  return (
    <PageShell width="form" className="max-md:[&_button]:min-h-[44px]">
      <div className="flex items-center justify-between">
        <Title>{record?.title || object?.label || ""}</Title>
        <span className="flex">
          <IconActionLink
            action="back"
            label={translate("crm.objects.back")}
            to={`/objects/${key}`}
          />
          <IconActionLink
            action="edit"
            label={translate("crm.objects.edit_record")}
            to={`/objects/${key}/${id}/edit`}
          />
          <IconAction
            action="trash"
            tone="destructive"
            label={translate("crm.objects.delete_record")}
            onClick={() => setConfirming(true)}
          />
        </span>
      </div>
      {(obj.failed || rec.failed) && <LoadError />}
      {confirming && (
        <p role="alert" className="mb-3 flex items-center gap-1 text-sm">
          {translate("crm.objects.confirm_delete_record")}
          <IconAction
            action="trash"
            tone="destructive"
            label={translate("crm.objects.confirm")}
            onClick={async () => {
              await api.removeRecord(key, Number(id));
              navigate(`/objects/${key}`);
            }}
          />
          <IconAction
            action="cancel"
            label={translate("crm.objects.cancel")}
            onClick={() => setConfirming(false)}
          />
        </p>
      )}
      {object && record && (
        <dl className="flex flex-col gap-3">{show(object, record)}</dl>
      )}
    </PageShell>
  );
};

const ObjectEdit = ({ api }: { api: ObjectsApi }) => {
  const navigate = useNavigate();
  const { key = "", id } = useParams();
  const obj = useLoaded(() => api.list(), [api]);
  const rec = useLoaded(
    () => (id ? api.record(key, Number(id)) : Promise.resolve(null)),
    [api, key, id],
  );
  const object = obj.value?.find((o) => o.key === key);
  const ready = object && (!id || rec.value);
  return (
    <PageShell width="form" className="max-md:[&_button]:min-h-[44px]">
      <Title>{rec.value?.title || object?.label || ""}</Title>
      {(obj.failed || rec.failed) && <LoadError />}
      {ready && (
        <RecordForm
          object={object}
          initial={rec.value?.data}
          onCancel={() => navigate(`/objects/${key}`)}
          onSubmit={async (values) => {
            const saved = id
              ? await api.updateRecord(key, Number(id), values)
              : await api.createRecord(key, values);
            navigate(`/objects/${key}/${saved.id}`);
          }}
        />
      )}
    </PageShell>
  );
};

/** Custom objects (CRM-8): the index, and a generic list, show and form per object. */
export const ObjectsPage = ({ api = defaultApi }: { api?: ObjectsApi }) => (
  <Routes>
    <Route index element={<ObjectsIndex api={api} />} />
    <Route path=":key" element={<ObjectList api={api} />} />
    <Route path=":key/new" element={<ObjectEdit api={api} />} />
    <Route path=":key/:id" element={<ObjectShow api={api} />} />
    <Route path=":key/:id/edit" element={<ObjectEdit api={api} />} />
  </Routes>
);
