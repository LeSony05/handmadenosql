import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { OrderDetail } from '@handmade/shared-types';

const sandboxUrl = 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html';

function canonicalQuery(params: Record<string, string>): string {
  const query = new URLSearchParams();
  for (const key of Object.keys(params).sort()) query.append(key, params[key]!);
  return query.toString();
}

function sign(params: Record<string, string>, secret: string): Buffer {
  return createHmac('sha512', secret).update(canonicalQuery(params), 'utf8').digest();
}

function gatewayDate(date: Date): string {
  const local = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  return local.toISOString().slice(0, 19).replace(/\D/g, '');
}

@Injectable()
export class VnpayService {
  private config() {
    const tmnCode = process.env.VNPAY_TMN_CODE?.trim();
    const secret = process.env.VNPAY_HASH_SECRET?.trim();
    const returnUrl = process.env.VNPAY_RETURN_URL?.trim();
    if (!tmnCode || !secret || !returnUrl) return null;
    try {
      const url = new URL(returnUrl);
      return /^https?:$/.test(url.protocol) && /^[a-zA-Z0-9]{8}$/.test(tmnCode)
        ? { tmnCode, secret, returnUrl: url.toString() }
        : null;
    } catch {
      return null;
    }
  }

  isAvailable() {
    return this.config() !== null;
  }

  checkoutUrl(order: OrderDetail, ipAddress: string): string {
    const config = this.config();
    if (!config) throw new ServiceUnavailableException('VNPAY Sandbox chưa được cấu hình');
    const createdAt = new Date(order.createdAt);
    const params = {
      vnp_Version: '2.1.0',
      vnp_Command: 'pay',
      vnp_TmnCode: config.tmnCode,
      vnp_Amount: String(order.totalVnd * 100),
      vnp_BankCode: 'VNPAYQR',
      vnp_CurrCode: 'VND',
      vnp_CreateDate: gatewayDate(createdAt),
      vnp_ExpireDate: gatewayDate(new Date(createdAt.getTime() + 15 * 60 * 1000)),
      vnp_IpAddr: ipAddress.replace(/^::ffff:/i, ''),
      vnp_Locale: 'vn',
      vnp_OrderInfo: `Thanh toan don hang ${order.id}`,
      vnp_OrderType: 'other',
      vnp_ReturnUrl: config.returnUrl,
      vnp_TxnRef: order.id,
    };
    return `${sandboxUrl}?${canonicalQuery(params)}&vnp_SecureHash=${sign(params, config.secret).toString('hex')}`;
  }

  verifyNotification(raw: Record<string, unknown>) {
    const config = this.config();
    const { vnp_SecureHash: hash, vnp_SecureHashType: _legacy, ...rest } = raw;
    if (!config || typeof hash !== 'string' || !/^[a-fA-F0-9]{128}$/.test(hash)) return null;
    const params: Record<string, string> = {};
    for (const [key, value] of Object.entries(rest)) {
      if (!key.startsWith('vnp_') || typeof value !== 'string') return null;
      params[key] = value;
    }
    if (!timingSafeEqual(Buffer.from(hash, 'hex'), sign(params, config.secret))) return null;
    const id = params.vnp_TxnRef;
    const amount = params.vnp_Amount;
    const transactionNo = params.vnp_TransactionNo;
    if (params.vnp_TmnCode !== config.tmnCode || !id || !/^[a-fA-F0-9]{24}$/.test(id) ||
      !amount || !/^\d{1,12}$/.test(amount) || !transactionNo || !/^\d{1,15}$/.test(transactionNo) ||
      !/^\d{2}$/.test(params.vnp_ResponseCode ?? '') || !/^\d{2}$/.test(params.vnp_TransactionStatus ?? '')) {
      return null;
    }
    return {
      id,
      amount: Number(amount),
      transactionNo,
      successful: params.vnp_ResponseCode === '00' && params.vnp_TransactionStatus === '00',
    };
  }
}
