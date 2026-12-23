/**
 * A table on tablets and desktops, a list of cards on phones.
 *
 * columns: [{ label, cell: (item) => node, className, hideBelow: "lg" | "xl" }]
 * card:    (item) => node, the phone version of a row
 */
export default function DataList({ label, items, columns, card, rowKey = (item) => item._id }) {
  const cls = (c) => `${c.className || ""} ${c.hideBelow ? `d-none d-${c.hideBelow}-table-cell` : ""}`.trim();
  return (
    <>
      <div className="card border-0 shadow-sm d-none d-md-block">
        <div className="table-responsive">
          <table className="table align-middle mb-0" aria-label={label}>
            <thead>
              <tr>
                {columns.map((c) => (
                  <th key={c.label} scope="col" className={cls(c)}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={rowKey(item)}>
                  {columns.map((c) => (
                    <td key={c.label} className={cls(c)}>
                      {c.cell(item)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <ul className="list-unstyled d-md-none mb-0 d-grid gap-2" aria-label={label}>
        {items.map((item) => (
          <li key={rowKey(item)} className="card border-0 shadow-sm">
            <div className="card-body p-3">{card(item)}</div>
          </li>
        ))}
      </ul>
    </>
  );
}
