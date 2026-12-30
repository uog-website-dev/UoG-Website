# UoGGebeya

UoGGebeya is the university shop module. A Site can sell campus products such as shirts, scarves, publications, images and videos. Each product has a price and a public preview. Students, staff, community members and other visitors can browse, add items to a cart and place an order.

The public shop is `/gebeya` when the `GEBEYA` module is enabled for that Site. Shipping the module does not turn it on for any Site. The shop uses the same full-width layout as UoGPay: a home image slider, category and product pages at catalogue width, and checkout that continues on the UoGPay payment page. A product can offer colour and size options, each with its own stock and preview image, plus a gallery of extra previews. The cart cannot raise a quantity above the stock still available for that option.

## Roles

| Role | Can do |
| --- | --- |
| Site administrator | Everything on that Site's shop |
| UoGGebeya Administrator | Catalogue, settings, order fulfillment and reports |
| UoGGebeya Product Manager | Categories, products, prices, stock and settings |
| UoGGebeya Auditor | Read catalogue, orders and reports |

## Orders

When UoGPay is enabled and a payment method is ready, checkout asks the customer to choose that method. The shop creates the order and a UoGPay payment for the cart total, then opens the selected online provider directly. The customer sees a warning before submitting a test payment. Bank transfers go to the UoGPay instructions. If an online provider cannot open, the payment page lets the customer resume the same transaction. Recovering a lost order response opens the existing payment without automatically starting it again. The shop payment service stays off the public UoGPay catalogue. The order becomes paid only when UoGPay marks that payment paid. A failed, expired or cancelled payment cancels the open shop order and restores stock. Shop staff confirm those payments in UoGPay; marking the shop order paid does not replace that check.

When UoGPay is not available, checkout supports campus pickup and bank transfer. Stock is reserved when the order is placed and restored if the order is cancelled. A transfer order stays open until the customer submits a bank reference and a shop administrator confirms payment. Digital image, video and publication download links are returned only after the order is paid, and only to the customer who holds the order access key.


## Checkout and fulfillment safeguards

Run CMS migration 0131 and restart the backend, Celery worker and Beat, then deploy both web apps. New sales use ETB. Before reopening a shop configured for another currency, review every price and save the shop settings in ETB. Sales totals cover live ETB orders only. Historical non-ETB records retain their original currency.

- The cart rechecks stock and prices. Physical and mixed carts require collection. Digital delivery through UoGPay requires a download for every item. Without UoGPay, customers can choose an enabled offline payment option. Transfer orders require a submitted bank reference before verification.
- The browser sends a random 64-character lowercase hexadecimal secret in the X-Gebeya-Attempt header. Keep this header out of logs. Reuse it only for the same checkout. An empty JSON object with the same secret recovers a committed order and its access keys. A missing attempt returns 404 on recovery. Clients omitting the header retain single-request behavior without retry protection.
- Every ten minutes Beat releases standalone unpaid reservations older than 24 hours with no submitted reference. UoGPay owns payment expiry for linked orders. Migration 0131 estimates historical reservations from current stock tracking. Check old orders whose tracking changed or whose options were previously deleted.
- TEST releases reserved stock and grants no download or fulfillment rights. REVIEW holds an unexpected settlement for Finance. Do not ship a cancelled order after a late settlement. Verify the payment, issue the refund outside the shop, then record its reference on the order. This records REFUNDED and releases any remaining reservation exactly once. The shop does not send money or reverse the provider receipt.
- Product managers can deactivate an option while outstanding orders exist. A stale stock edit requires reopening the product. Product updates include quantity changes in the audit log.

## Private downloads

Public previews and the sample shop assets are public by design. Hiding a public URL at checkout cannot make the original file confidential. Use a separate, approved private original for paid access. From the backend container, run the following with the actual Site ID, product slug and mounted file.

```sh
python manage.py gebeya_private_file SITE_ID PRODUCT_SLUG /path/to/approved.pdf
```

The command accepts PDFs for publications, MP4 or WebM for videos, and JPEG, PNG or WebP for images. It is for trusted operator-supplied files. Future order lines retain the version purchased. The paid order view returns a signed five-minute URL for private products. Refresh the order to renew it. The download checks the hostname, enabled shop, payment status and Site again. Keep download URLs out of access logs. Existing public and third-party links remain shareable and are not converted automatically.
