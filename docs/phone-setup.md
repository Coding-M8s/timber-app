# Set up your phone

Watch and control Timber from an iPhone or an Android phone. It takes a few
minutes, on your own Wi-Fi, with no account and no code to type.

## Connect over Wi-Fi

1. On the computer, open Settings, Phone, and press **Connect a phone**. It is
   in the command palette too.
2. Put the phone on the same Wi-Fi as the computer.
3. Choose **iPhone** or **Android** in the window, and follow its steps. They
   start by scanning the QR code with the phone's camera.

**The phone cannot scan?** Open the address shown in the window in the phone's
browser, and tap **Connect**. Both screens show six digits. Press **Allow** on
the computer only if they are the same.

Keep the window on the computer open until it says the phone is connected.

## Connect a computer

On the computer to be controlled, open Settings, Phone, and press **Connect a
computer**. Copy the link, open it in a browser on the other computer, give
that computer a name, and press **Pair**. A paired computer can use your
terminals, so send the link only to your own, and revoke it if it is lost.

## Keep it on the home screen

- **iPhone:** in Safari, tap Share, then Add to Home Screen, then Add. Apple
  makes you do this yourself. Open Timber from the home screen. If it shows a
  Connect button, tap it and press Allow on the computer.
- **Android:** in Chrome's menu, tap Add to Home screen. Over plain Wi-Fi the
  icon opens in Chrome. The full-screen app needs the step below.

## Away from home (optional)

Timber works on your Wi-Fi without this. [Tailscale](https://tailscale.com), a
free private network, lets the phone reach the computer from anywhere, and
gives it an `https://` address. With that address the phone can get
notifications, use Timber's microphone button, and, on Android, install the
full-screen app. Over plain Wi-Fi phones block the first two; the keyboard's
own microphone still works.

In the Connect a phone window, open **Use it away from home**: it checks each
step and says what is left. The details are in
[the HTTPS address through Tailscale](phone.md#the-https-address-through-tailscale).

## Not working?

The window lists what to fix:

- **The page does not open:** the phone is on another Wi-Fi, a guest network,
  mobile data, or a VPN.
- **Still nothing on the same Wi-Fi:** a firewall on the computer blocks TCP
  port 7420.
- **The code is wrong, used, or too old:** press New code and scan again. A
  code works once, for 10 minutes.
- **An `https://` address does not open:** Tailscale is off on the phone.

To remove a phone or a computer, press Revoke beside it in Settings, Phone.
