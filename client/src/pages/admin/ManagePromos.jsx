import { useState } from "react";
import { toast } from "react-toastify";
import api, { getErrorMessage } from "../../api/axios.js";
import { useConfirm } from "../../components/ConfirmProvider.jsx";
import DataList from "../../components/DataList.jsx";
import EmptyState, { LoadError } from "../../components/EmptyState.jsx";
import ItemActions from "../../components/ItemActions.jsx";
import Loader from "../../components/Loader.jsx";
import Modal from "../../components/Modal.jsx";
import useLoad from "../../hooks/useLoad.js";
import { dayKey, formatDate } from "../../utils/format.js";

// Whether members get the promo today, which also depends on its dates.
const stateOf = (p) => {
  const now = Date.now();
  if (p.status !== "active") return { label: "Off", color: "secondary" };
  if (new Date(p.endDate).getTime() < now) return { label: "Ended", color: "secondary" };
  if (new Date(p.startDate).getTime() > now) return { label: "Scheduled", color: "info" };
  return { label: "Live", color: "success" };
};
const State = ({ promo }) => {
  const { label, color } = stateOf(promo);
  return <span className={`badge bg-${color}`}>{label}</span>;
};
const dates = (p) => `${formatDate(p.startDate)} to ${formatDate(p.endDate)}`;
const plansOf = (p) => (p.appliesToPlans?.length ? p.appliesToPlans.map((x) => x.name).join(", ") : "All plans");

function PromoForm({ promo, onClose, onSaved }) {
  const [form, setForm] = useState({
    promoName: promo?.promoName || "",
    code: promo?.code || "",
    discountPercentage: promo?.discountPercentage ?? 10,
    startDate: dayKey(promo?.startDate),
    endDate: dayKey(promo?.endDate),
    status: promo?.status || "active",
    description: promo?.description || "",
  });
  const [busy, setBusy] = useState(false);
  const field = (name) => ({
    id: `promo-${name}`,
    className: "form-control",
    value: form[name],
    onChange: (e) => setForm({ ...form, [name]: e.target.value }),
  });

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    const body = {
      ...form,
      discountPercentage: Number(form.discountPercentage),
      // Whole local days. A bare date would mean 8 AM in the Philippines, which
      // ends the promo on the morning of its last day.
      startDate: new Date(`${form.startDate}T00:00:00`).toISOString(),
      endDate: new Date(`${form.endDate}T23:59:59.999`).toISOString(),
    };
    try {
      if (promo) await api.patch(`/promos/${promo._id}`, body);
      else await api.post("/promos", body);
      toast.success(promo ? "Promo saved" : "Promo added");
      onSaved();
    } catch (err) {
      toast.error(getErrorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={promo ? "Edit promo" : "Add promo"}
      onClose={onClose}
      onSubmit={save}
      closeOnBackdrop={false}
      footer={
        <>
          <button type="button" className="btn btn-outline-secondary" onClick={onClose}>
            <i className="bi bi-x-lg me-2" aria-hidden="true" />
            Cancel
          </button>
          <button className="btn btn-primary" disabled={busy}>
            <i className={`bi ${promo ? "bi-check-lg" : "bi-plus-lg"} me-2`} aria-hidden="true" />
            {busy ? "Saving..." : promo ? "Save changes" : "Add promo"}
          </button>
        </>
      }
    >
      <div className="row g-3">
        <div className="col-12">
          <label className="form-label" htmlFor="promo-promoName">
            Name
          </label>
          <input {...field("promoName")} required data-autofocus="" />
        </div>
        <div className="col-6">
          <label className="form-label" htmlFor="promo-discountPercentage">
            Discount (%)
          </label>
          <input {...field("discountPercentage")} type="number" min="0" max="100" step="any" required />
        </div>
        <div className="col-6">
          <label className="form-label" htmlFor="promo-code">
            Code (optional)
          </label>
          <input {...field("code")} autoCapitalize="characters" autoComplete="off" />
        </div>
        <div className="col-sm-6">
          <label className="form-label" htmlFor="promo-startDate">
            First day
          </label>
          <input {...field("startDate")} type="date" required />
        </div>
        <div className="col-sm-6">
          <label className="form-label" htmlFor="promo-endDate">
            Last day
          </label>
          <input {...field("endDate")} type="date" min={form.startDate} required />
        </div>
        <div className="col-12">
          <label className="form-label" htmlFor="promo-description">
            Description (optional)
          </label>
          <input {...field("description")} />
        </div>
        <div className="col-12">
          <label className="form-label" htmlFor="promo-status">
            Status
          </label>
          <select {...field("status")} className="form-select">
            <option value="active">On</option>
            <option value="inactive">Off</option>
          </select>
        </div>
      </div>
    </Modal>
  );
}

export default function ManagePromos() {
  const confirm = useConfirm();
  const { data: promos, loading, reload } = useLoad(async () => (await api.get("/promos?all=true")).data.data);
  const [editing, setEditing] = useState(null); // a promo, or {} for a new one

  if (!promos) return loading ? <Loader /> : <LoadError what="the promos" onRetry={reload} />;

  const toggle = async (p) => {
    try {
      await api.patch(`/promos/${p._id}/toggle`);
      reload();
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  };
  const remove = async (p) => {
    const ok = await confirm({
      title: `Delete "${p.promoName}"?`,
      message: "This can't be undone. To stop offering it but keep it, switch it off instead.",
      confirmLabel: "Delete promo",
      confirmIcon: "bi-trash",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.delete(`/promos/${p._id}`);
      toast.success("Promo deleted");
      reload();
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  };
  const actions = (p) => (
    <ItemActions
      name={p.promoName}
      on={p.status === "active"}
      onToggle={() => toggle(p)}
      onEdit={() => setEditing(p)}
      onDelete={() => remove(p)}
    />
  );

  return (
    <>
      <div className="page-head">
        <h1 className="page-title mb-0">Promotions</h1>
        <button type="button" className="btn btn-primary" onClick={() => setEditing({})}>
          <i className="bi bi-plus-lg me-2" aria-hidden="true" />
          Add promo
        </button>
      </div>
      {promos.length === 0 ? (
        <EmptyState icon="bi-tags" title="No promos yet">
          Live promos are applied automatically when members buy a plan.
        </EmptyState>
      ) : (
        <DataList
          label="Promotions"
          items={promos}
          columns={[
            {
              label: "Name",
              cell: (p) => (
                <>
                  <div className="fw-semibold">{p.promoName}</div>
                  <div className="small text-muted">{p.description}</div>
                </>
              ),
            },
            { label: "Discount", cell: (p) => `${p.discountPercentage}%` },
            { label: "Code", hideBelow: "lg", cell: (p) => p.code || "-" },
            { label: "Dates", hideBelow: "lg", cell: dates },
            { label: "Plans", hideBelow: "xl", cell: plansOf },
            { label: "Status", cell: (p) => <State promo={p} /> },
            { label: "Actions", className: "text-end", cell: actions },
          ]}
          card={(p) => (
            <>
              <div className="d-flex justify-content-between gap-3">
                <div className="min-w-0">
                  <div className="fw-semibold">{p.promoName}</div>
                  <div className="small text-muted">
                    {p.code ? `Code ${p.code} · ` : ""}
                    {plansOf(p)}
                  </div>
                  <div className="small text-muted">{dates(p)}</div>
                </div>
                <div className="text-end">
                  <div className="fw-semibold mb-1">{p.discountPercentage}%</div>
                  <State promo={p} />
                </div>
              </div>
              <div className="mt-2">{actions(p)}</div>
            </>
          )}
        />
      )}
      {editing && (
        <PromoForm
          promo={editing._id ? editing : null}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </>
  );
}
