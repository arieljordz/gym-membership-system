import { useSelector } from "react-redux";

/** Chart colours for the current theme. */
export default function useChartColors() {
  const dark = useSelector((s) => s.theme.mode === "dark");
  return {
    brand: "#fb5607",
    text: dark ? "#a0a9b4" : "#59626e",
    line: dark ? "#2e353d" : "#e6e9ed",
    muted: dark ? "#4a5460" : "#c5ccd4",
  };
}
