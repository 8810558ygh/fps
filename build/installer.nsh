!macro PreserveHeroesDuelPlayerData
  ${If} ${FileExists} "$INSTDIR\双雄对决资料\*.*"
  ${AndIfNot} ${FileExists} "$TEMP\heroes-duel-data-preserve\*.*"
    Rename "$INSTDIR\双雄对决资料" "$TEMP\heroes-duel-data-preserve"
  ${EndIf}
!macroend

!macro RestoreHeroesDuelPlayerData
  ${If} ${FileExists} "$TEMP\heroes-duel-data-preserve\*.*"
  ${AndIfNot} ${FileExists} "$INSTDIR\双雄对决资料\*.*"
    Rename "$TEMP\heroes-duel-data-preserve" "$INSTDIR\双雄对决资料"
  ${EndIf}
!macroend

!macro customInit
  !insertmacro PreserveHeroesDuelPlayerData
!macroend

!macro customUnInstall
  ${If} ${isUpdated}
    !insertmacro PreserveHeroesDuelPlayerData
  ${EndIf}
!macroend

!macro customInstall
  !insertmacro RestoreHeroesDuelPlayerData
!macroend
