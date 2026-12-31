import { useEffect, useState } from "react";
import api from "../api/axios.js";
import { formatDateTime } from "../utils/format.js";
import Popover from "./Popover.jsx";

export default function NotificationsMenu() {
  const [notifs, setNotifs] = useState([]);
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let loading = false;
    const load = async () => {
      if (loading) return; // still waiting for the server
      loading = true;
      try {
        const { data } = await api.get("/notifications");
        setNotifs(data.data);
        setUnread(data.meta?.unread || 0);
      } catch {
        /* ignore */
      }
      loading = false;
    };
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, []);

  const markAll = async () => {
    try {
      await api.patch("/notifications/read-all");
      setUnread(0);
      setNotifs((n) => n.map((x) => ({ ...x, isRead: true })));
    } catch {
      /* they stay unread; the next refresh shows the real state */
    }
  };

  return (
    <Popover
      wide
      label={unread ? `Notifications, ${unread} unread` : "Notifications"}
      trigger={
        <>
          <i className="bi bi-bell" aria-hidden="true" />
          {unread > 0 && <span className="icon-btn-count">{unread > 99 ? "99+" : unread}</span>}
        </>
      }
    >
      {() => (
        <>
          <div className="d-flex justify-content-between align-items-center px-3 py-2">
            <strong>Notifications</strong>
            {unread > 0 && (
              <button type="button" className="btn btn-link btn-sm px-0" onClick={markAll}>
                <i className="bi bi-check2-all me-1" aria-hidden="true" />
                Mark all as read
              </button>
            )}
          </div>
          <div className="notif-list">
            {notifs.length === 0 && <div className="notif text-muted">No notifications yet.</div>}
            {notifs.map((n) => (
              <div key={n._id} className={`notif ${n.isRead ? "" : "notif-unread"}`}>
                <div className="fw-semibold">{n.title}</div>
                <div>{n.message}</div>
                <div className="text-muted small mt-1">{formatDateTime(n.createdAt)}</div>
              </div>
            ))}
          </div>
        </>
      )}
    </Popover>
  );
}
