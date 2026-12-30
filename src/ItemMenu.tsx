import Menu from "./Menu";

/** Edit and Delete for one item, behind a "⋯" button. */
export default function ItemMenu({
  title,
  onEdit,
  onDelete,
}: {
  title: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <Menu
      label="⋯"
      ariaLabel={"Options for " + title}
      className="quiet item-menu"
      options={[
        { kind: "edit", label: "Edit", emoji: "✏️" },
        { kind: "delete", label: "Delete", emoji: "🗑️" },
      ]}
      onPick={(kind) => (kind === "edit" ? onEdit() : onDelete())}
    />
  );
}
