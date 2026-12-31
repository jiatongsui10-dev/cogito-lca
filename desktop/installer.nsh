; The setup keeps a copy of itself for automatic updates. Cogito LCA has none, so the copy would only take space.
!macro customInstall
  SetShellVarContext current
  RMDir /r "$LOCALAPPDATA\cogito-lca-updater"
  ${if} $installMode == "all"
    SetShellVarContext all
  ${endif}
!macroend
