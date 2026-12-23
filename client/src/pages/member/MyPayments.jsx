import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";
import api, { getErrorMessage } from "../../api/axios.js";
import DataList from "../../components/DataList.jsx";
import EmptyState, { LoadError } from "../../components/EmptyState.jsx";
import Loader from "../../components/Loader.jsx";
import Modal from "../../components/Modal.jsx";
import useLoad from "../../hooks/useLoad.js";
import { downloadFile } from "../../utils/download.js";
import { peso, formatDate, titleCase } from "../../utils/format.js";
import { METHOD_LABEL, STATUS_BADGE } from "../../utils/constants.js";

function Status({ payment }) {
  return (
    <>
      <span className={`badge bg-${STATUS_BADGE[payment.status] || "secondary"}`}>{titleCase(payment.status)}</span>
      {payment.status === "rejected" && payment.rejectionReason && (
        <div className="small text-muted mt-1">{payment.rejectionReason}</div>
      )}
    </>
  );
}

function Documents({ payment, onViewProof }) {
  const [busy, setBusy] = useState(false);
  const receipt = async () => {
    setBusy(true);
    try {
      await downloadFile(`/payments/${payment._id}/receipt`, `receipt-${payment.receiptNumber || payment._id}.pdf`);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="d-flex gap-2">
      {payment.status === "approved" && (
        <button type="button" className="btn btn-sm btn-outline-secondary" onClick={receipt} disabled={busy}>
          <i className="bi bi-download me-1" aria-hidden="true" /> Receipt
        </button>
      )}
      {payment.proofImage && (
        <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => onViewProof(payment)}>
          <i className="bi bi-image me-1" aria-hidden="true" /> Proof
        </button>
      )}
    </div>
  );
}

const planName = (p) => p.subscription?.plan?.name || "-";
const method = (p) => METHOD_LABEL[p.method] || titleCase(p.method);

export default function MyPayments() {
  const { data: payments, loading, reload } = useLoad(async () => (await api.get("/payments/mine")).data.data);
  const [proof, setProof] = useState(null);

  // Proof images are served only to their owner, so fetch with auth and show
  // them from a blob URL. Cloudinary proofs are already full URLs.
  const viewProof = async (p) => {
    if (p.proofImage.startsWith("http")) return setProof(p.proofImage);
    try {
      const { data } = await api.get(`/payments/${p._id}/proof`, { responseType: "blob" });
      setProof(URL.createObjectURL(data));
    } catch {
      toast.error("Couldn't open that image. Please try again.");
    }
  };
  const closeProof = () => {
    if (proof.startsWith("blob:")) URL.revokeObjectURL(proof);
    setProof(null);
  };

  if (!payments) return loading ? <Loader /> : <LoadError what="your payments" onRetry={reload} />;

  return (
    <>
      <h1 className="page-title mb-3">Payments</h1>
      {payments.length === 0 ? (
        <EmptyState
          icon="bi-receipt"
          title="No payments yet"
          action={
            <Link to="/plans" className="btn btn-primary">
              <i className="bi bi-card-checklist me-2" aria-hidden="true" />
              See plans
            </Link>
          }
        >
          Your payments and receipts show up here.
        </EmptyState>
      ) : (
        <DataList
          label="Payments"
          items={payments}
          columns={[
            { label: "Date", className: "text-nowrap", cell: (p) => formatDate(p.createdAt) },
            { label: "Plan", cell: (p) => <span className="fw-medium">{planName(p)}</span> },
            { label: "Amount", cell: (p) => peso(p.amount) },
            { label: "Method", hideBelow: "lg", cell: method },
            { label: "Reference", hideBelow: "xl", cell: (p) => p.referenceNumber || "-" },
            { label: "Status", cell: (p) => <Status payment={p} /> },
            { label: "Documents", cell: (p) => <Documents payment={p} onViewProof={viewProof} /> },
          ]}
          card={(p) => (
            <>
              <div className="d-flex justify-content-between gap-3">
                <div>
                  <div className="fw-semibold">{planName(p)}</div>
                  <div className="small text-muted">
                    {formatDate(p.createdAt)} · {method(p)}
                  </div>
                  {p.referenceNumber && <div className="small text-muted text-break">Ref. {p.referenceNumber}</div>}
                </div>
                <div className="text-end">
                  <div className="fw-semibold mb-1">{peso(p.amount)}</div>
                  <Status payment={p} />
                </div>
              </div>
              {(p.status === "approved" || p.proofImage) && (
                <div className="mt-3">
                  <Documents payment={p} onViewProof={viewProof} />
                </div>
              )}
            </>
          )}
        />
      )}
      {proof && (
        <Modal title="Proof of payment" size="lg" onClose={closeProof}>
          <img src={proof} alt="Your proof of payment" className="img-fluid rounded d-block mx-auto" />
        </Modal>
      )}
    </>
  );
}
