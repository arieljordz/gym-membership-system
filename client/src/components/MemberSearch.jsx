import { useEffect, useId, useState } from "react";
import api, { getErrorMessage } from "../api/axios.js";
import { STATUS_BADGE } from "../utils/constants.js";
import { formatDate, titleCase } from "../utils/format.js";

const MIN_CHARS = 2;

export function MembershipBadge({ member }) {
  if (member.status === "disabled") return <span className="badge bg-secondary">Account disabled</span>;
  const m = member.membership;
  if (!m) return <span className="badge bg-secondary">No membership</span>;
  return (
    <span className={`badge text-wrap text-start bg-${STATUS_BADGE[m.status] || "secondary"}`}>
      {titleCase(m.status)} until {formatDate(m.coverageEnd || m.endDate)}
    </span>
  );
}

/**
 * Finds members by name, email or phone as staff type. `action(member)` draws
 * the button on each result. Remount it (change its `key`) to clear it.
 */
export default function MemberSearch({ action, inputRef, autoFocus }) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [state, setState] = useState({ results: null, error: "" });
  const q = query.trim();

  useEffect(() => {
    setState({ results: null, error: "" });
    if (q.length < MIN_CHARS) return undefined;
    let stale = false; // a slower answer to an older search must not win
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get(`/front-desk/members?q=${encodeURIComponent(q)}`);
        if (!stale) setState({ results: data.data, error: "" });
      } catch (e) {
        if (!stale) setState({ results: null, error: getErrorMessage(e) });
      }
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [q]);

  const { results, error } = state;
  let status = "";
  if (error) status = error;
  else if (q.length >= MIN_CHARS) {
    if (!results) status = "Searching...";
    else if (results.length === 0) status = `No members match "${q}".`;
  }

  return (
    <div>
      <label className="form-label" htmlFor={id}>
        Name, email or phone
      </label>
      <input
        id={id}
        ref={inputRef}
        type="search"
        className="form-control"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        autoFocus={autoFocus}
        autoComplete="off"
      />
      <div className="small text-muted mt-2" role="status">
        {status}
      </div>
      {results?.length > 0 && (
        <ul className="row-list">
          {results.map((m) => (
            <li key={m._id} className="align-items-center">
              <div className="min-w-0">
                <div className="fw-semibold">
                  {m.firstName} {m.lastName}
                </div>
                <div className="small text-muted text-break mb-1">
                  {m.email}
                  {m.contactNumber ? ` · ${m.contactNumber}` : ""}
                </div>
                <MembershipBadge member={m} />
              </div>
              <div className="flex-shrink-0">{action(m)}</div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
