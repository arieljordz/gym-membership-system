import { useEffect, useState } from "react";
import { Chart as ChartJS, CategoryScale, LinearScale, BarElement, Tooltip } from "chart.js";
import { Bar } from "react-chartjs-2";
import api from "../api/axios.js";
import useChartColors from "../hooks/useChartColors.js";

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip);

const LEVEL = {
  quiet: { label: "Quiet", color: "success" },
  moderate: { label: "Moderate", color: "warning" },
  busy: { label: "Busy", color: "danger" },
  unknown: { label: "Not enough data yet", color: "secondary" },
};
const hourLabel = (h) => `${((h + 11) % 12) + 1}${h < 12 ? "a" : "p"}`;
// Opening-hours range shown on the chart.
const FIRST_HOUR = 5;
const LAST_HOUR = 23;

// How busy the gym is now, and typical check-ins per hour over the last 4 weeks.
export default function BusynessCard({ title = "How busy is the gym?" }) {
  const [data, setData] = useState(null);
  const { brand, text, line, muted } = useChartColors();

  useEffect(() => {
    let alive = true;
    let loading = false;
    const load = () => {
      if (loading) return; // still waiting for the server
      loading = true;
      api
        .get("/attendance/busyness")
        .then(({ data: r }) => alive && setData(r.data))
        .catch(() => {})
        .finally(() => (loading = false));
    };
    load();
    const id = setInterval(load, 5 * 60_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  if (!data) return null;
  const level = LEVEL[data.level] || LEVEL.unknown;
  const hours = data.typical.filter((t) => t.hour >= FIRST_HOUR && t.hour <= LAST_HOUR);

  return (
    <div className="card border-0 shadow-sm h-100">
      <div className="card-body pb-0 d-flex justify-content-between align-items-center">
        <h2 className="h4 mb-0">{title}</h2>
        <span className={`badge bg-${level.color}`}>{level.label}</span>
      </div>
      <div className="card-body">
        <div className="mb-2">
          <span className="stat-number me-2">{data.current}</span>
          <span className="text-muted">{data.current === 1 ? "person" : "people"} in the gym now</span>
        </div>
        <div className="chart-box" style={{ height: 140 }}>
          <Bar
            data={{
              labels: hours.map((t) => hourLabel(t.hour)),
              datasets: [
                {
                  label: "Typical check-ins",
                  data: hours.map((t) => t.avgCheckIns),
                  backgroundColor: hours.map((t) => (t.hour === data.hourNow ? brand : muted)),
                  borderRadius: 3,
                },
              ],
            }}
            options={{
              maintainAspectRatio: false,
              plugins: { legend: { display: false } },
              scales: {
                y: { beginAtZero: true, ticks: { precision: 0, color: text }, grid: { color: line } },
                x: { ticks: { color: text }, grid: { display: false } },
              },
            }}
          />
        </div>
        <div className="small text-muted mt-1">Usual check-ins per hour over the last 4 weeks. This hour is orange.</div>
      </div>
    </div>
  );
}
