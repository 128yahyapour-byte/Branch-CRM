; iBshop Daily Report - Windows installer hooks
; Installed at install time:
;   1) the bundled Vazirmatn font family (Regular, Medium, SemiBold, Bold, ExtraBold)
;      for every app on Windows, not only this app's pages and PDF output;
;   2) a Windows Firewall inbound rule for the app executable so the other
;      computers of the branch can open the shared LAN page without a prompt.
; The font goes to the per-machine Fonts folder when the installer runs elevated
; (all-users install); a per-user install adds it under the current user's fonts.

!include LogicLib.nsh
!include WinMessages.nsh

!define IB_FONT_KEY "Software\Microsoft\Windows NT\CurrentVersion\Fonts"
!define IB_FONT_RES "$INSTDIR\resources\fonts"
!define IB_FW_RULE "iBshop Daily Report (LAN)"
!define IB_APP_EXE "$INSTDIR\IB Daily Report.exe"

Var IbAdmin
Var IbFontDir

!macro IbInstallFontFile FILE KEYNAME
  ${If} ${FileExists} "${IB_FONT_RES}\${FILE}"
    CopyFiles /SILENT "${IB_FONT_RES}\${FILE}" "$IbFontDir"
    ${If} $IbAdmin == 1
      WriteRegStr HKLM "${IB_FONT_KEY}" "${KEYNAME} (TrueType)" "${FILE}"
    ${Else}
      WriteRegStr HKCU "${IB_FONT_KEY}" "${KEYNAME} (TrueType)" "$IbFontDir\${FILE}"
    ${EndIf}
    System::Call 'gdi32::AddFontResourceEx(t "$IbFontDir\${FILE}", i 0, p 0) i .r1'
  ${EndIf}
!macroend

Function IbInstallExtras
  System::Call 'shell32::IsUserAnAdmin() i .r0'
  StrCpy $IbAdmin $R0
  ${If} $IbAdmin == 1
    StrCpy $IbFontDir "$WINDIR\Fonts"
  ${Else}
    StrCpy $IbFontDir "$LOCALAPPDATA\Microsoft\Windows\Fonts"
  ${EndIf}
  CreateDirectory "$IbFontDir"

  !insertmacro IbInstallFontFile "Vazirmatn-Regular.ttf" "Vazirmatn Regular"
  !insertmacro IbInstallFontFile "Vazirmatn-Medium.ttf" "Vazirmatn Medium"
  !insertmacro IbInstallFontFile "Vazirmatn-SemiBold.ttf" "Vazirmatn SemiBold"
  !insertmacro IbInstallFontFile "Vazirmatn-Bold.ttf" "Vazirmatn Bold"
  !insertmacro IbInstallFontFile "Vazirmatn-ExtraBold.ttf" "Vazirmatn ExtraBold"

  SendMessage ${HWND_BROADCAST} ${WM_FONTCHANGE} 0 0 /TIMEOUT=1000

  ${If} $IbAdmin == 1
    ExecWait '"$SYSDIR\netsh.exe" advfirewall firewall delete rule name="${IB_FW_RULE}"'
    ExecWait '"$SYSDIR\netsh.exe" advfirewall firewall add rule name="${IB_FW_RULE}" dir=in action=allow program="${IB_APP_EXE}" enable=yes profile=domain,private'
  ${EndIf}
FunctionEnd

Function un.IbRemoveExtras
  DeleteRegValue HKLM "${IB_FONT_KEY}" "Vazirmatn Regular (TrueType)"
  DeleteRegValue HKLM "${IB_FONT_KEY}" "Vazirmatn Medium (TrueType)"
  DeleteRegValue HKLM "${IB_FONT_KEY}" "Vazirmatn SemiBold (TrueType)"
  DeleteRegValue HKLM "${IB_FONT_KEY}" "Vazirmatn Bold (TrueType)"
  DeleteRegValue HKLM "${IB_FONT_KEY}" "Vazirmatn ExtraBold (TrueType)"
  DeleteRegValue HKCU "${IB_FONT_KEY}" "Vazirmatn Regular (TrueType)"
  DeleteRegValue HKCU "${IB_FONT_KEY}" "Vazirmatn Medium (TrueType)"
  DeleteRegValue HKCU "${IB_FONT_KEY}" "Vazirmatn SemiBold (TrueType)"
  DeleteRegValue HKCU "${IB_FONT_KEY}" "Vazirmatn Bold (TrueType)"
  DeleteRegValue HKCU "${IB_FONT_KEY}" "Vazirmatn ExtraBold (TrueType)"

  Delete /REBOOTOK "$WINDIR\Fonts\Vazirmatn-Regular.ttf"
  Delete /REBOOTOK "$WINDIR\Fonts\Vazirmatn-Medium.ttf"
  Delete /REBOOTOK "$WINDIR\Fonts\Vazirmatn-SemiBold.ttf"
  Delete /REBOOTOK "$WINDIR\Fonts\Vazirmatn-Bold.ttf"
  Delete /REBOOTOK "$WINDIR\Fonts\Vazirmatn-ExtraBold.ttf"
  Delete /REBOOTOK "$LOCALAPPDATA\Microsoft\Windows\Fonts\Vazirmatn-Regular.ttf"
  Delete /REBOOTOK "$LOCALAPPDATA\Microsoft\Windows\Fonts\Vazirmatn-Medium.ttf"
  Delete /REBOOTOK "$LOCALAPPDATA\Microsoft\Windows\Fonts\Vazirmatn-SemiBold.ttf"
  Delete /REBOOTOK "$LOCALAPPDATA\Microsoft\Windows\Fonts\Vazirmatn-Bold.ttf"
  Delete /REBOOTOK "$LOCALAPPDATA\Microsoft\Windows\Fonts\Vazirmatn-ExtraBold.ttf"

  SendMessage ${HWND_BROADCAST} ${WM_FONTCHANGE} 0 0 /TIMEOUT=1000

  ExecWait '"$SYSDIR\netsh.exe" advfirewall firewall delete rule name="${IB_FW_RULE}"'
FunctionEnd

!macro customInstall
  Call IbInstallExtras
!macroend

!macro customUnInstall
  Call un.IbRemoveExtras
!macroend
