import { useEffect, useState } from "react";
import { toast } from "react-toastify";
import api, { getErrorMessage } from "../../api/axios.js";
import { useConfirm } from "../../components/ConfirmProvider.jsx";
import Loader from "../../components/Loader.jsx";
import Modal from "../../components/Modal.jsx";
import Pagination from "../../components/Pagination.jsx";
import { downloadFile } from "../../utils/download.js";
import { peso, formatDateTime, titleCase } from "../../utils/format.js";

export default function AdminPayments() {
  const confirm = useConfirm();
  const [loading, setLoading] = useState(true);
  const [payments, setPayments] = useState([]);
  const [meta, setMeta] = useState({ page: 1, pages: 1 });
  const [status, setStatus] = useState("pending");
  const [page, setPage] = useState(1);
  const [proof, setProof] = useState(null);

  const load = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page, limit: 10 });
      if (status) params.set("status", status);
      const { data } = await api.get(`/payments?${params.toString()}`);
      setPayments(data.data);
      setMeta(data.meta);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, status]);

  const approve = async (p) => {
    try {
      await api.patch(`/payments/${p._id}/approve`);
      toast.success("Payment approved & membership activated");
      load();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };
  const reject = async (p) => {
    const answer = await confirm({
      title: "Reject this payment?",
      message: `${peso(p.amount)} from ${p.member?.firstName || "this member"} ${p.member?.lastName || ""}`.trim(),
      confirmLabel: "Reject payment",
      danger: true,
      fields: [{ name: "reason", label: "Reason", defaultValue: "Invalid proof of payment", maxLength: 200 }],
    });
    if (!answer) return;
    try {
      await api.patch(`/payments/${p._id}/reject`, { reason: answer.reason });
      toast.info("Payment rejected");
      load();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  // Locally stored proofs are only served to signed-in admins/owners, so fetch
  // them with the auth header and show them from a blob URL. Cloudinary proofs
  // are already full URLs.
  const openProof = async (p) => {
    if (p.proofImage?.startsWith("http")) return setProof(p.proofImage);
    try {
      const { data } = await api.get(`/payments/${p._id}/proof`, { responseType: "blob" });
      setProof(URL.createObjectURL(data));
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };
  const closeProof = () => {
    if (proof?.startsWith("blob:")) URL.revokeObjectURL(proof);
    setProof(null);
  };

  return (
    <div>
      <div className="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
        <h1 className="page-title mb-0">Payments</h1>
        <div className="btn-group filter-tabs">
          {["pending", "approved", "rejected", ""].map((s) => (
            <button key={s || "all"} className={`btn btn-sm ${status === s ? "btn-primary" : "btn-outline-secondary"}`} onClick={() => { setPage(1); setStatus(s); }}>
              {s ? titleCase(s) : "All"}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <Loader />
      ) : (
        <div className="card border-0 shadow-sm">
          <div className="table-responsive">
            <table className="table align-middle mb-0">
              <thead className="table-light">
                <tr>
                  <th>Member</th>
                  <th>Plan</th>
                  <th>Amount</th>
                  <th>Method</th>
                  <th>Reference</th>
                  <th>Submitted</th>
                  <th>Status</th>
                  <th className="text-end">Actions</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p._id}>
                    <td className="fw-semibold">
                      {p.member?.firstName} {p.member?.lastName}
                      <div className="small text-muted">{p.member?.email}</div>
                    </td>
                    <td>{p.subscription?.plan?.name || "-"}</td>
                    <td>{peso(p.amount)}</td>
                    <td className="text-uppercase small">{p.method}</td>
                    <td className="small">{p.referenceNumber || "-"}</td>
                    <td className="small">{formatDateTime(p.createdAt)}</td>
                    <td>
                      <span className={`badge bg-${p.status === "approved" ? "success" : p.status === "rejected" ? "danger" : "warning text-dark"}`}>
                        {p.status}
                      </span>
                    </td>
                    <td className="text-end" style={{ minWidth: 200 }}>
                      {p.proofImage && (
                        <button className="btn btn-sm btn-outline-secondary me-1" onClick={() => openProof(p)}>
                          <i className="bi bi-image" />
                        </button>
                      )}
                      {p.status === "approved" && (
                        <button
                          className="btn btn-sm btn-outline-secondary me-1"
                          title={p.receiptNumber || "Receipt"}
                          onClick={() => downloadFile(`/payments/${p._id}/receipt`, `receipt-${p._id}.pdf`).catch((e) => toast.error(getErrorMessage(e)))}
                        >
                          <i className="bi bi-file-earmark-text" />
                        </button>
                      )}
                      {p.status === "pending" && (
                        <>
                          <button className="btn btn-sm btn-success me-1" onClick={() => approve(p)}>
                            Approve
                          </button>
                          <button className="btn btn-sm btn-outline-danger" onClick={() => reject(p)}>
                            Reject
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
                {payments.length === 0 && (
                  <tr>
                    <td colSpan={8} className="text-center text-muted py-4">
                      No payments found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <Pagination page={meta.page} pages={meta.pages} onChange={setPage} />

      {proof && (
        <Modal title="Proof of payment" size="lg" onClose={closeProof}>
          <img src={proof} alt="Uploaded proof of payment" className="img-fluid rounded d-block mx-auto" />
        </Modal>
      )}
    </div>
  );
}
