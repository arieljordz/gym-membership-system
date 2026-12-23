import { useEffect, useState } from "react";
import { toast } from "react-toastify";
import api, { getErrorMessage } from "../../api/axios.js";
import { useConfirm } from "../../components/ConfirmProvider.jsx";
import Loader from "../../components/Loader.jsx";
import Modal from "../../components/Modal.jsx";
import { formatDate } from "../../utils/format.js";

const today = new Date().toISOString().slice(0, 10);
const empty = { promoName: "", code: "", discountPercentage: 10, startDate: today, endDate: today, status: "active", description: "" };

export default function ManagePromos() {
  const confirm = useConfirm();
  const [loading, setLoading] = useState(true);
  const [promos, setPromos] = useState([]);
  const [show, setShow] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(empty);

  const load = async () => {
    const { data } = await api.get("/promos?all=true");
    setPromos(data.data);
  };
  useEffect(() => {
    load().finally(() => setLoading(false));
  }, []);

  const openCreate = () => {
    setEditing(null);
    setForm(empty);
    setShow(true);
  };
  const openEdit = (p) => {
    setEditing(p);
    setForm({
      promoName: p.promoName,
      code: p.code || "",
      discountPercentage: p.discountPercentage,
      startDate: String(p.startDate).slice(0, 10),
      endDate: String(p.endDate).slice(0, 10),
      status: p.status,
      description: p.description || "",
    });
    setShow(true);
  };

  const save = async (e) => {
    e.preventDefault();
    const payload = { ...form, discountPercentage: Number(form.discountPercentage) };
    try {
      if (editing) await api.patch(`/promos/${editing._id}`, payload);
      else await api.post("/promos", payload);
      toast.success(`Promo ${editing ? "updated" : "created"}`);
      setShow(false);
      load();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const toggle = async (p) => {
    await api.patch(`/promos/${p._id}/toggle`);
    load();
  };
  const remove = async (p) => {
    const ok = await confirm({
      title: `Delete "${p.promoName}"?`,
      message: "This can't be undone. To stop offering it but keep it, deactivate it instead.",
      confirmLabel: "Delete promo",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.delete(`/promos/${p._id}`);
      toast.success("Promo deleted");
      load();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  if (loading) return <Loader />;

  return (
    <div>
      <div className="d-flex justify-content-between align-items-center mb-3">
        <h1 className="page-title mb-0">Promotions</h1>
        <button className="btn btn-primary" onClick={openCreate}>
          <i className="bi bi-plus-lg me-1" /> Add Promo
        </button>
      </div>

      <div className="card border-0 shadow-sm">
        <div className="table-responsive">
          <table className="table align-middle mb-0">
            <thead className="table-light">
              <tr>
                <th>Name</th>
                <th>Code</th>
                <th>Discount</th>
                <th>Window</th>
                <th>Status</th>
                <th className="text-end">Actions</th>
              </tr>
            </thead>
            <tbody>
              {promos.map((p) => (
                <tr key={p._id}>
                  <td>
                    <div className="fw-semibold">{p.promoName}</div>
                    <small className="text-muted">{p.description}</small>
                  </td>
                  <td>{p.code || "-"}</td>
                  <td>{p.discountPercentage}%</td>
                  <td className="small">
                    {formatDate(p.startDate)} - {formatDate(p.endDate)}
                  </td>
                  <td>
                    <span className={`badge bg-${p.status === "active" ? "success" : "secondary"}`}>{p.status}</span>
                  </td>
                  <td className="text-end">
                    <button className="btn btn-sm btn-outline-secondary me-1" onClick={() => toggle(p)} aria-label={`${p.status === "active" ? "Deactivate" : "Activate"} ${p.promoName}`}>
                      <i className={`bi ${p.status === "active" ? "bi-toggle-on" : "bi-toggle-off"}`} />
                    </button>
                    <button className="btn btn-sm btn-outline-secondary me-1" onClick={() => openEdit(p)} aria-label={`Edit ${p.promoName}`}>
                      <i className="bi bi-pencil" />
                    </button>
                    <button className="btn btn-sm btn-outline-danger" onClick={() => remove(p)} aria-label={`Delete ${p.promoName}`}>
                      <i className="bi bi-trash" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {show && (
        <Modal
          title={editing ? "Edit promo" : "Add promo"}
          onClose={() => setShow(false)}
          onSubmit={save}
          footer={
            <>
              <button type="button" className="btn btn-outline-secondary" onClick={() => setShow(false)}>
                Cancel
              </button>
              <button className="btn btn-primary">{editing ? "Save changes" : "Create promo"}</button>
            </>
          }
        >
          <div className="row g-3">
            <div className="col-md-8">
              <label className="form-label" htmlFor="promo-field-1">Promo Name</label>
              <input id="promo-field-1" className="form-control" value={form.promoName} onChange={(e) => setForm({ ...form, promoName: e.target.value })} required />
            </div>
            <div className="col-md-4">
              <label className="form-label" htmlFor="promo-field-2">Code</label>
              <input id="promo-field-2" className="form-control" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
            </div>
            <div className="col-md-4">
              <label className="form-label" htmlFor="promo-field-3">Discount %</label>
              <input id="promo-field-3" type="number" min="0" max="100" className="form-control" value={form.discountPercentage} onChange={(e) => setForm({ ...form, discountPercentage: e.target.value })} required />
            </div>
            <div className="col-md-4">
              <label className="form-label" htmlFor="promo-field-4">Start Date</label>
              <input id="promo-field-4" type="date" className="form-control" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} required />
            </div>
            <div className="col-md-4">
              <label className="form-label" htmlFor="promo-field-5">End Date</label>
              <input id="promo-field-5" type="date" className="form-control" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} required />
            </div>
            <div className="col-md-6">
              <label className="form-label" htmlFor="promo-field-6">Status</label>
              <select id="promo-field-6" className="form-select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
            <div className="col-12">
              <label className="form-label" htmlFor="promo-field-7">Description</label>
              <input id="promo-field-7" className="form-control" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
