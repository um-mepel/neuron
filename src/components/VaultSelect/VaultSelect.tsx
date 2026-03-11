import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { useNotesStore } from "../../store/notes";
import { useEffect, useState } from "react";

export function VaultSelect() {
  const loadFileTree = useNotesStore((s) => s.loadFileTree);
  const [currentVault, setCurrentVault] = useState<string | null>(null);

  useEffect(() => {
    invoke<string | null>("get_vault_path").then(setCurrentVault);
  }, []);

  const handleSelectVault = async () => {
    const selected = await open({ directory: true, multiple: false });
    if (selected && typeof selected === "string") {
      await invoke("set_vault_path", { path: selected });
      setCurrentVault(selected);
      await loadFileTree();
    }
  };

  return (
    <div className="mt-6">
      {currentVault && (
        <p className="text-xs text-base-500 mb-3 truncate" title={currentVault}>
          Vault: {currentVault}
        </p>
      )}
      <button
        onClick={handleSelectVault}
        className="px-4 py-2 bg-base-700 hover:bg-base-600 text-base-200 rounded-lg text-sm font-medium transition-colors border border-base-600 hover:border-accent-blue/30"
      >
        {currentVault ? "Change Vault" : "Select Vault Folder"}
      </button>
    </div>
  );
}
