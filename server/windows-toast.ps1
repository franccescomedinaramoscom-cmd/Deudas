$ErrorActionPreference = 'Stop'
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$appId = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
$manager = [Windows.UI.Notifications.ToastNotificationManager]
$notifier = $manager::CreateToastNotifier($appId)
if ($null -ne $notifier.Setting -and $notifier.Setting.ToString() -ne 'Enabled') { throw 'Windows notifications disabled' }
if (!$env:DEUDAS_TOAST) { Write-Output 'Enabled'; exit }
$message = ConvertFrom-Json -InputObject $env:DEUDAS_TOAST
$document = New-Object Windows.Data.Xml.Dom.XmlDocument
$document.LoadXml('<toast><visual><binding template="ToastGeneric"><text></text><text></text></binding></visual></toast>')
$texts = $document.GetElementsByTagName('text')
$texts.Item(0).InnerText = 'Deudas | ' + $message.title
$texts.Item(1).InnerText = $message.body
$toast = [Windows.UI.Notifications.ToastNotification]::new($document)
$toast.Tag = $message.tag.Substring(0,16)
$toast.Group = 'Deudas'
$toast.ExpirationTime = [DateTimeOffset]::Now.AddSeconds($message.ttl)
$notifier.Show($toast)
Start-Sleep -Milliseconds 750
$shown = $manager::History.GetHistory($appId) | Where-Object { $_.Group -eq 'Deudas' -and $_.Tag -eq $toast.Tag }
if ($shown) { Write-Output 'InHistory' } else { Write-Output 'Submitted' }
