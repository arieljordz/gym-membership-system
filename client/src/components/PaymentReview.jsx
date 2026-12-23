import { useEffect, useState } from "react";
import { toast } from "react-toastify";
import api, { getErrorMessage } from "../api/axios.js";
import { METHOD_LABEL, STATUS_BADGE } from "../utils/constants.js";
import { downloadFile } from "../utils/download.js";
import { formatDateTime, fullName, peso, titleCase } from "../utils/format.js";
import { useConfirm } from "./ConfirmProvider.jsx";
import Modal from "./Modal.jsx";

// Locally stored proofs are only served to signed-in admins and owners, so
// fetch them with auth and show a blob URL. Cloudinary proofs are full URLs.
function useProof(payment) {
  const [proof, setProof] = useState({ id: null, src: null, failed: false });
  const { _id: id, proofImage } = payment;

  useEffect(() => {
    if (!proofImage) return undefined;
    if (proofImage.startsWith("http")) {
      setProof({ id, src: proofImage, failed: false });
      return undefined;
    }
    let gone = false;
    let url = null;
    api
      .get(`/payments/${id}/proof`, { responseType: "blob" })
      .then(({ data }) => {
        if (gone) return;
        url = URL.createObjectURL(data);
        setProof({ id, src: url, failed: false });
      })
      .catch(() => !gone && setProof({ id, src: null, failed: true }));
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, proofImage]);

  // Never show the previous payment's proof beside this one.
  return proof.id === id ? proof : { src: null, failed: false };
}

function Proof({ payment }) {
  const { src, failed } = useProof(payment);
  if (!payment.proofImage) {
    return <div className="review-proof text-muted">Paid at the front desk, so there's no proof image.</div>;
  }
  if (failed) {
    return (
      <div className="review-proof text-muted" role="alert">
        The proof image couldn't be opened.
      </div>
    );
  }
  if (!src) return <div className="review-proof text-muted">Loading proof...</div>;
  return (
    <a className="review-proof" href={src} target="_blank" rel="noreferrer">
      <img src={src} alt={`Proof of payment from ${fullName(payment.member) || "a deleted member"}`} />
      <span>Open full size</span>
    </a>
  );
}

/**
 * A payment with its proof beside the details. Pending payments are approved
 * or rejected here. `onReviewed()` runs after a decision, `onStale()` when the
 * server refuses one, usually because someone else already decided.
 */
export default function PaymentReview({ payment, onClose, onReviewed, onStale }) {
  const confirm = useConfirm();
  const [busy, setBusy] = useState("");
  const pending = payment.status === "pending";
  const name = fullName(payment.member) || "Deleted member";

  const decide = async (action, body, done) => {
    setBusy(action);
    try {
      await api.patch(`/payments/${payment._id}/${action}`, body);
      toast.success(done);
      onReviewed();
    } catch (e) {
      toast.error(getErrorMessage(e));
      if (e.response) onStale();
    } finally {
      setBusy("");
    }
  };

  const approve = () => decide("approve", undefined, `Approved. ${name}'s membership is active.`);
  const reject = async () => {
    const answer = await confirm({
      title: "Reject this payment?",
      message: `${peso(payment.amount)} from ${name}. They'll see your reason and can send a new proof.`,
      confirmLabel: "Reject payment",
      confirmIcon: "bi-x-lg",
      danger: true,
      fields: [{ name: "reason", label: "Reason", defaultValue: "Invalid proof of payment", maxLength: 200, required: true }],
    });
    if (answer) await decide("reject", { reason: answer.reason.trim() }, "Payment rejected.");
  };

  const receipt = async () => {
    setBusy("receipt");
    try {
      await downloadFile(`/payments/${payment._id}/receipt`, `receipt-${payment.receiptNumber || payment._id}.pdf`);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setBusy("");
    }
  };

  const rows = [
    ["Member", name],
    ["Email", payment.member?.email],
    ["Plan", payment.subscription?.plan?.name],
    ["Paid with", METHOD_LABEL[payment.method] || titleCase(payment.method)],
    ["Submitted", formatDateTime(payment.createdAt)],
    ["Receipt", payment.receiptNumber],
    ["Reason", payment.rejectionReason],
  ].filter(([, value]) => value);

  let footer = null;
  if (pending) {
    footer = (
      <>
        <button type="button" className="btn btn-outline-danger" onClick={reject} disabled={Boolean(busy)}>
          <i className="bi bi-x-lg me-2" aria-hidden="true" />
          Reject
        </button>
        <button type="button" className="btn btn-primary" onClick={approve} disabled={Boolean(busy)}>
          <i className="bi bi-check-lg me-2" aria-hidden="true" />
          {busy === "approve" ? "Approving..." : "Approve"}
        </button>
      </>
    );
  } else if (payment.status === "approved") {
    footer = (
      <button type="button" className="btn btn-outline-secondary" onClick={receipt} disabled={Boolean(busy)}>
        <i className="bi bi-download me-2" aria-hidden="true" />
        Receipt (PDF)
      </button>
    );
  }

  return (
    <Modal title={pending ? "Review payment" : "Payment details"} size="lg" onClose={onClose} footer={footer}>
      <div className="review">
        <Proof payment={payment} />
        <div>
          <div className="pay-box mb-2">
            <div className="small text-muted">{pending ? "The proof should show" : "Amount"}</div>
            <div className="pay-amount">{peso(payment.amount)}</div>
            <div className="text-break">{payment.referenceNumber ? `Ref. ${payment.referenceNumber}` : "No reference number"}</div>
          </div>
          <dl className="summary mb-0">
            <div>
              <dt>Status</dt>
              <dd>
                <span className={`badge bg-${STATUS_BADGE[payment.status] || "secondary"}`}>{titleCase(payment.status)}</span>
              </dd>
            </div>
            {rows.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd className="text-break">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </Modal>
  );
}
