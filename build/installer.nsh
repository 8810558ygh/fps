!macro MigrateLegacyHeroesDuelData SOURCE
  ${If} ${FileExists} "${SOURCE}\profile.json"
    CreateDirectory "$DOCUMENTS\双雄对决资料"
    ExecWait '"$SYSDIR\robocopy.exe" "${SOURCE}" "$DOCUMENTS\双雄对决资料" /E /XO /R:1 /W:1 /NFL /NDL /NJH /NJS /NP'
  ${EndIf}
!macroend

!macro customInit
  !insertmacro MigrateLegacyHeroesDuelData "$TEMP\heroes-duel-data-preserve"
  !insertmacro MigrateLegacyHeroesDuelData "$INSTDIR\双雄对决资料"
  !insertmacro MigrateLegacyHeroesDuelData "$INSTDIR\..\双雄对决资料"
  !insertmacro MigrateLegacyHeroesDuelData "$INSTDIR\..\双雄对决资料备份"
!macroend
