# Atithi Kitwe: table ordering

Customers scan the QR code on their table, choose food on their phone and send the order to the kitchen. They pay staff at the table or counter.

## Try it on this computer

1. Double-click `start-website.cmd`. Keep the black window open while you use the site.
2. The first time, the window shows a link to create the staff account. Open it and choose your own username and password.
3. In the staff area, open **Tables and QR codes** and click **Open** under a table to order as a customer.

Staff sign in at `/staff`, or with the "Staff account" link at the bottom of the order status page.

To try it on a phone on the same Wi-Fi, open the staff area using this computer's network address (for example `http://192.168.1.20:3010/staff`) and scan the codes shown there. Windows may ask you to allow the connection.

## Put it online

The site needs a host that runs Node 24 (or the included `Dockerfile`) and keeps files on a permanent disk. Hosts that wipe files on restart would lose your orders and QR codes.

Settings for the host:

| Name | Value |
| --- | --- |
| `DATA_DIR` | Folder on the permanent disk, for example `/data` |
| `PUBLIC_URL` | Your web address, for example `https://order.example.com` |
| `SETUP_CODE` | A long secret of your choice, used once to create the staff account |

Start command: `npm start`. Run only one copy of the site at a time.

On Railway (Hobby plan), using its command line tool from this folder:

1. `railway login`, then `railway up --new --name atithi`. It uses the `Dockerfile`.
2. Add a volume to the service, mounted at `/data`, **before** anyone uses the site.
3. Add the settings above under Variables, with the address from step 4 as `PUBLIC_URL`.
4. `railway domain` gives the site a public address. A custom domain can be added in the service settings.

**Print the QR codes only after the site is online and the web address is final.** Table codes are created with the database, so codes printed from this computer will not work online.

## Table codes

Every QR card has a 4-digit table code at the bottom. Customers type it with each order, so having the link is not enough to order. After 20 wrong tries at one table (shared by everyone on the same Wi-Fi) it stops accepting codes for 15 minutes.

Someone who has been at the table could remember the code or keep a photo of the card. If that happens, use **New code** (or **Change every table's code**) on the Tables and QR codes page and print the card again. The QR code itself stays the same.

## Good to know

- A working day runs until 4 in the morning: orders after midnight count in the night before, and order numbers restart at 4.

- Orders, menu and photos are all in the `data` folder. Copy that folder, with the site stopped, to make a backup.
- Forgotten password: stop the site, run `npm run reset-staff`, start it again and open the new setup link. Orders and menu are kept.
- `seed.js` is only the starting menu. After the first start, change the menu in the staff area.
- Days and times use Zambian time. Set `TZ` to change it.
