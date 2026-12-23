import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { toast } from "react-toastify";
import api, { getErrorMessage } from "../../api/axios.js";
import { useConfirm } from "../../components/ConfirmProvider.jsx";
import Modal from "../../components/Modal.jsx";
import PagedList from "../../components/PagedList.jsx";
import usePagedList from "../../hooks/usePagedList.js";
import { formatDate, fullName, titleCase } from "../../utils/format.js";

const ROLES = {
  member: { label: "a member", icon: "bi-person", access: "They will only see their own membership." },
  staff: { label: "staff", icon: "bi-person-badge", access: "They will be able to check members in, register members and take payments." },
  admin: { label: "an admin", icon: "bi-shield-lock", access: "They will have full access, including payments, reports and other users." },
};

const Status = ({ user }) => (
  <span className={`badge bg-${user.status === "active" ? "success" : "secondary"}`}>{titleCase(user.status)}</span>
);
const Role = ({ user }) => (
  <span className={`badge bg-${user.role === "member" ? "secondary" : "info"}`}>{titleCase(user.role)}</span>
);

function ManageUser({ user, onClose, onSaved }) {
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const name = fullName(user);

  const run = async (question, request, done) => {
    if (question && !(await confirm(question))) return;
    setBusy(true);
    try {
      await request();
      toast.success(done);
      onSaved();
    } catch (e) {
      toast.error(getErrorMessage(e));
      setBusy(false);
    }
  };
  const patch = (body) => () => api.patch(`/users/${user._id}`, body);

  const setRole = (role) =>
    run(
      { title: `Make ${name} ${ROLES[role].label}?`, message: ROLES[role].access, confirmLabel: "Change role", confirmIcon: "bi-person-gear" },
      patch({ role }),
      "Role updated"
    );
  const disable = () =>
    run(
      {
        title: `Disable ${name}?`,
        message: "They won't be able to sign in until you enable the account again.",
        confirmLabel: "Disable account",
        confirmIcon: "bi-person-slash",
        danger: true,
      },
      patch({ status: "disabled" }),
      "Account disabled"
    );
  const enable = () => run(null, patch({ status: "active" }), "Account enabled");
  const remove = () =>
    run(
      {
        title: `Delete ${name}?`,
        message: "This can't be undone. To block access but keep the account, disable it instead.",
        confirmLabel: "Delete account",
        confirmIcon: "bi-trash",
        danger: true,
      },
      () => api.delete(`/users/${user._id}`),
      "Account deleted"
    );

  return (
    <Modal title={name} size="sm" onClose={onClose}>
      <div className="text-muted text-break">{user.email}</div>
      {user.contactNumber && <div className="text-muted">{user.contactNumber}</div>}
      <div className="d-flex gap-2 mt-2">
        <Role user={user} />
        <Status user={user} />
      </div>

      <h3 className="h5 mt-4 mb-2">Role</h3>
      <div className="segmented" role="group" aria-label="Role">
        {Object.keys(ROLES).map((r) => (
          <button key={r} type="button" aria-pressed={user.role === r} onClick={() => r !== user.role && setRole(r)} disabled={busy}>
            <i className={`bi ${ROLES[r].icon} me-1`} aria-hidden="true" />
            {titleCase(r)}
          </button>
        ))}
      </div>

      <h3 className="h5 mt-4 mb-2">Account</h3>
      <div className="d-grid gap-2">
        {user.status === "active" ? (
          <button type="button" className="btn btn-outline-secondary" onClick={disable} disabled={busy}>
            <i className="bi bi-person-slash me-2" aria-hidden="true" />
            Disable account
          </button>
        ) : (
          <button type="button" className="btn btn-outline-success" onClick={enable} disabled={busy}>
            <i className="bi bi-person-check me-2" aria-hidden="true" />
            Enable account
          </button>
        )}
        <button type="button" className="btn btn-outline-danger" onClick={remove} disabled={busy}>
          <i className="bi bi-trash me-2" aria-hidden="true" />
          Delete account
        </button>
      </div>
    </Modal>
  );
}

export default function Members() {
  const me = useSelector((s) => s.auth.user);
  const [typed, setTyped] = useState("");
  const [filters, setFilters] = useState({ search: "", role: "", status: "" });
  const [open, setOpen] = useState(null);
  const list = usePagedList("/users", filters);

  // Search once typing pauses.
  useEffect(() => {
    const timer = setTimeout(() => setFilters((f) => ({ ...f, search: typed.trim() })), 300);
    return () => clearTimeout(timer);
  }, [typed]);

  const set = (name) => (e) => setFilters((f) => ({ ...f, [name]: e.target.value }));
  const action = (u) =>
    u._id === me?._id ? (
      <span className="text-muted">You</span>
    ) : (
      <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => setOpen(u)} aria-label={`Manage ${fullName(u)}`}>
        <i className="bi bi-person-gear me-1" aria-hidden="true" />
        Manage
      </button>
    );

  return (
    <>
      <h1 className="page-title mb-3">Members and users</h1>
      <div className="filters" role="search">
        <div className="filters-wide">
          <label className="form-label" htmlFor="user-search">
            Name or email
          </label>
          <input
            id="user-search"
            type="search"
            className="form-control"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
          />
        </div>
        <div>
          <label className="form-label" htmlFor="user-role">
            Role
          </label>
          <select id="user-role" className="form-select" value={filters.role} onChange={set("role")}>
            <option value="">All</option>
            <option value="member">Member</option>
            <option value="staff">Staff</option>
            <option value="admin">Admin</option>
          </select>
        </div>
        <div>
          <label className="form-label" htmlFor="user-status">
            Status
          </label>
          <select id="user-status" className="form-select" value={filters.status} onChange={set("status")}>
            <option value="">All</option>
            <option value="active">Active</option>
            <option value="disabled">Disabled</option>
          </select>
        </div>
      </div>

      <PagedList
        list={list}
        what="the members"
        label="Members and users"
        empty={{ icon: "bi-people", title: "Nobody matches", children: "Try another name or change the filters." }}
        columns={[
          { label: "Name", cell: (u) => <span className="fw-semibold">{fullName(u)}</span> },
          { label: "Email", cell: (u) => <span className="text-break">{u.email}</span> },
          { label: "Role", cell: (u) => <Role user={u} /> },
          { label: "Status", cell: (u) => <Status user={u} /> },
          { label: "Joined", className: "text-nowrap", hideBelow: "lg", cell: (u) => formatDate(u.createdAt) },
          { label: "Actions", className: "text-end", cell: action },
        ]}
        card={(u) => (
          <div className="d-flex justify-content-between align-items-center gap-3">
            <div className="min-w-0">
              <div className="fw-semibold">{fullName(u)}</div>
              <div className="small text-muted text-break">{u.email}</div>
              <div className="small text-muted mb-2">Joined {formatDate(u.createdAt)}</div>
              <div className="d-flex gap-2">
                <Role user={u} />
                <Status user={u} />
              </div>
            </div>
            <div className="flex-shrink-0">{action(u)}</div>
          </div>
        )}
      />

      {open && (
        <ManageUser
          user={open}
          onClose={() => setOpen(null)}
          onSaved={() => {
            setOpen(null);
            list.reload();
          }}
        />
      )}
    </>
  );
}
