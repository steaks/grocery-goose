import { Icon } from "./Icon";

/** What the app does, under the heading on the welcome and invite pages. */
export function Pitch() {
  return (
    <ul className="pitch">
      <li>
        <span className="pitch-icon">
          <Icon size={20}>
            <path d="M10 6h10M10 12h10M10 18h10" />
            <path d="M3.5 6l1.5 1.5L7.5 5M3.5 12l1.5 1.5 2.5-2.5M3.5 18l1.5 1.5 2.5-2.5" />
          </Icon>
        </span>
        Manage your grocery list with your family.
      </li>
      <li>
        <span className="pitch-icon">
          <Icon size={20}>
            <path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z" />
            <circle cx="7.5" cy="7.5" r="1.5" />
          </Icon>
        </span>
        Compare prices at your local grocery stores.
      </li>
    </ul>
  );
}
