declare module "razorpay" {
  export interface RazorpayOptions {
    key_id: string;
    key_secret: string;
  }

  export interface OrderCreateParams {
    amount: number;
    currency: string;
    receipt: string;
    notes?: Record<string, string>;
  }

  export interface Order {
    id: string;
    entity: string;
    amount: number;
    amount_paid: number;
    amount_due: number;
    currency: string;
    receipt: string;
    status: string;
    created_at: number;
  }

  export interface Orders {
    create(params: OrderCreateParams): Promise<Order>;
    fetch(orderId: string): Promise<Order>;
    all(params?: Record<string, unknown>): Promise<{ items: Order[] }>;
  }

  export interface SubscriptionCreateParams {
    plan_id: string;
    total_count: number;
    quantity?: number;
    notes?: Record<string, string>;
  }

  export interface Subscription {
    id: string;
    entity: string;
    plan_id: string;
    status: string;
    short_url?: string;
    created_at: number;
  }

  export interface Subscriptions {
    create(params: SubscriptionCreateParams): Promise<Subscription>;
    fetch(subscriptionId: string): Promise<Subscription>;
    cancel(subscriptionId: string, cancelAtCycleEnd?: boolean): Promise<Subscription>;
  }

  class Razorpay {
    constructor(options: RazorpayOptions);
    orders: Orders;
    subscriptions: Subscriptions;
  }

  export default Razorpay;
}

