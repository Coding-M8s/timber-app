# Throwaway: wait for Electrobun's permission box, save the screen, and press Yes.
param([string]$Out)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$shell = New-Object -ComObject WScript.Shell
for ($i = 0; $i -lt 120; $i++) {
  if ($shell.AppActivate("Camera & Microphone Access")) {
    Start-Sleep 1
    $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $image = New-Object System.Drawing.Bitmap $b.Width, $b.Height
    [System.Drawing.Graphics]::FromImage($image).CopyFromScreen(0, 0, 0, 0, $image.Size)
    $image.Save("$Out/dialog.png")
    $shell.SendKeys("y"); Write-Output "PRESSED yes"; exit 0
  }
  Start-Sleep -Milliseconds 500
}
Write-Output "DIALOG never came"
