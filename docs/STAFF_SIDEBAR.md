Responsive staff sidebar

What I changed:
- staff_js/staff-sidebar.js now injects a hamburger button into `.top-header .header-right` on DOMContentLoaded. The button contains an <img> element with class `hamburger-icon-img` and a fallback material icon element.
- staff_css/staff-common.css includes styles to show the hamburger button at widths <= 768px and swaps the image to the material 'close' icon when the sidebar is open.

Custom icon:
- To use your own icon (like the screenshot you provided), place a 24x24 PNG at `assets/sidebar-icon.png`.
- The script will automatically try `assets/sidebar-icon.png` first, then fall back to `assets/Mcafe_logo.png` if missing.

Behavior:
- At <=768px the sidebar is hidden by default and the hamburger button appears in the header.
- Clicking the button toggles the `sidebar-mobile-open` class on the body, shows an overlay and swaps the button content to a close icon.

Placement and customization:
- On mobile (<=768px) the hamburger button is placed inside the `.top-header` (top-left area) so it no longer overlaps page content and doesn't use a backdrop blur. You can change its position by editing `.hamburger-btn` rules in `staff_css/staff-common.css`.
- To change the size or the touch target, modify `width`, `height`, and `padding` in the same rule.

Notes:
- The code attempts to be non-destructive: if your pages already include a logout button or other sidebar elements the script won't duplicate them.
- If you want the hamburger in other pages, ensure the page contains a `.top-header .header-right` element and includes `staff_css/staff-common.css` and `staff_js/staff-sidebar.js`.

How to change the icon path:
- Edit `staff_js/staff-sidebar.js` and change `preferredIcon` and `fallbackIcon` variables.

If you want, I can also embed the exact screenshot image into the repo (copy it into `assets/sidebar-icon.png`) if you provide the image file to add here.