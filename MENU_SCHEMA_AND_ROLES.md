# Menu Schema And Roles

This project uses one shared Realtime Database node for menu data:

```text
/menu/{itemId}
```

## Shared Menu Item Shape

Use the same fields across admin, staff, and customer pages:

- `id` - menu item ID like `M001`
- `name` - drink or food name
- `category` - `Coffee`, `Non-Coffee`, `Tea`, `Ice Blended`, `Smoothies`, or `Add On`
- `price` - single price for normal items
- `priceHot` / `priceCold` - optional dual pricing for hot/cold drinks
- `description` - optional short text
- `imageUrl` - uploaded image URL or data URL
- `available` - boolean for stock/ordering state
- `createdAt` - ISO timestamp when created
- `updatedAt` - ISO timestamp when last changed

## Role Permissions

### Admin

- Add new menu items
- Edit drink details
- Upload/update images
- Delete items
- Toggle availability

### Staff

- View menu
- Toggle availability only
- No create, edit, image, or delete access

### Customer

- Read-only menu access
- View name, category, price, add-ons, image, and availability
- No write access

## Recommended Flow

- Admin writes to `/menu/{itemId}`
- Staff updates only `available` and `updatedAt`
- Customer reads the same `/menu` path in realtime

## Important Notes

- Keep the same field names on all pages.
- Use Firebase Realtime Database listeners so all pages update immediately.
- Apply `database.rules.json` so staff cannot edit price, name, or images.
