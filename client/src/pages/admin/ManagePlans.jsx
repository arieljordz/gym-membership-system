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
import { peso, plural, titleCase } from "../../utils/format.js";

const TYPE_DAYS = { daily: 1, weekly: 7, monthly: 30 };

function PlanForm({ plan, onClose, onSaved }) {
  const [form, setForm] = useState({
    name: plan?.name || "",
    type: plan?.type || "monthly",
    durationDays: plan?.durationDays ?? 30,
    price: plan?.price ?? "",
    description: plan?.description || "",
    features: (plan?.features || []).join("\n"),
  });
  const [busy, setBusy] = useState(false);
  const field = (name) => ({
    id: `plan-${name}`,
    className: "form-control",
    value: form[name],
    onChange: (e) => setForm({ ...form, [name]: e.target.value }),
  });

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    const body = {
      ...form,
      durationDays: Number(form.durationDays),
      price: Number(form.price),
      features: form.features
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean),
    };
    try {
      if (plan) await api.patch(`/plans/${plan._id}`, body);
      else await api.post("/plans", body);
      toast.success(plan ? "Plan saved" : "Plan added");
      onSaved();
    } catch (err) {
      toast.error(getErrorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={plan ? "Edit plan" : "Add plan"}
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
            <i className={`bi ${plan ? "bi-check-lg" : "bi-plus-lg"} me-2`} aria-hidden="true" />
            {busy ? "Saving..." : plan ? "Save changes" : "Add plan"}
          </button>
        </>
      }
    >
      <div className="row g-3">
        <div className="col-12">
          <label className="form-label" htmlFor="plan-name">
            Name
          </label>
          <input {...field("name")} required data-autofocus="" />
        </div>
        <div className="col-sm-4">
          <label className="form-label" htmlFor="plan-type">
            Type
          </label>
          <select
            id="plan-type"
            className="form-select"
            value={form.type}
            onChange={(e) => {
              const type = e.target.value;
              setForm({ ...form, type, durationDays: TYPE_DAYS[type] ?? form.durationDays });
            }}
          >
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
            <option value="custom">Custom</option>
          </select>
        </div>
        <div className="col-6 col-sm-4">
          <label className="form-label" htmlFor="plan-durationDays">
            Days
          </label>
          <input {...field("durationDays")} type="number" min="1" required />
        </div>
        <div className="col-6 col-sm-4">
          <label className="form-label" htmlFor="plan-price">
            Price (₱)
          </label>
          <input {...field("price")} type="number" min="0" step="0.01" required />
        </div>
        <div className="col-12">
          <label className="form-label" htmlFor="plan-description">
            Description (optional)
          </label>
          <input {...field("description")} />
        </div>
        <div className="col-12">
          <label className="form-label" htmlFor="plan-features">
            What's included (optional)
          </label>
          <textarea {...field("features")} rows={4} aria-describedby="plan-features-help" />
          <div className="form-text" id="plan-features-help">
            One per line.
          </div>
        </div>
      </div>
    </Modal>
  );
}

export default function ManagePlans() {
  const confirm = useConfirm();
  const { data: plans, loading, reload } = useLoad(async () => (await api.get("/plans?all=true")).data.data);
  const [editing, setEditing] = useState(null); // a plan, or {} for a new one

  if (!plans) return loading ? <Loader /> : <LoadError what="the plans" onRetry={reload} />;

  const toggle = async (p) => {
    try {
      await api.patch(`/plans/${p._id}/toggle`);
      reload();
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  };
  const remove = async (p) => {
    const ok = await confirm({
      title: `Delete "${p.name}"?`,
      message: "This can't be undone. To stop offering it but keep it, switch it off instead.",
      confirmLabel: "Delete plan",
      confirmIcon: "bi-trash",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.delete(`/plans/${p._id}`);
      toast.success("Plan deleted");
      reload();
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  };
  const actions = (p) => (
    <ItemActions name={p.name} on={p.isActive} onToggle={() => toggle(p)} onEdit={() => setEditing(p)} onDelete={() => remove(p)} />
  );

  return (
    <>
      <div className="page-head">
        <h1 className="page-title mb-0">Plans</h1>
        <button type="button" className="btn btn-primary" onClick={() => setEditing({})}>
          <i className="bi bi-plus-lg me-2" aria-hidden="true" />
          Add plan
        </button>
      </div>
      {plans.length === 0 ? (
        <EmptyState icon="bi-card-checklist" title="No plans yet">
          Add a plan so members have something to buy.
        </EmptyState>
      ) : (
        <DataList
          label="Plans"
          items={plans}
          columns={[
            {
              label: "Name",
              cell: (p) => (
                <>
                  <div className="fw-semibold">{p.name}</div>
                  <div className="small text-muted">{p.description}</div>
                </>
              ),
            },
            { label: "Type", hideBelow: "lg", cell: (p) => titleCase(p.type) },
            { label: "Length", className: "text-nowrap", cell: (p) => plural(p.durationDays, "day") },
            { label: "Price", cell: (p) => peso(p.price) },
            { label: "Actions", className: "text-end", cell: actions },
          ]}
          card={(p) => (
            <>
              <div className="d-flex justify-content-between gap-3">
                <div className="min-w-0">
                  <div className="fw-semibold">{p.name}</div>
                  <div className="small text-muted">{p.description}</div>
                </div>
                <div className="text-end">
                  <div className="fw-semibold">{peso(p.price)}</div>
                  <div className="small text-muted text-nowrap">{plural(p.durationDays, "day")}</div>
                </div>
              </div>
              <div className="mt-2">{actions(p)}</div>
            </>
          )}
        />
      )}
      {editing && (
        <PlanForm
          plan={editing._id ? editing : null}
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
