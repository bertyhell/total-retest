import pg from 'pg';

export type DeliveryUpdateData = {
	status: ('pending' | 'sent' | 'failed');
	attempts: number;
	error: string | null;
	id: string;
}

export type DeliveryUpdateResult = {
	id: string;
	status: ('pending' | 'sent' | 'failed');
	attempts: number;
}

export async function deliveryUpdate(client: pg.Client | pg.Pool | pg.PoolClient, data: DeliveryUpdateData): Promise<DeliveryUpdateResult> {
	const sql = `
	UPDATE notification_deliveries
	SET status = $1, attempts = $2, error = $3,
	    sent_at = CASE WHEN $1 = 'sent' THEN now() ELSE sent_at END
	WHERE id = $4
	RETURNING id, status, attempts
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [data.status, data.attempts, data.error, data.id] })
		.then(res => mapArrayToDeliveryUpdateResult(res.rows[0]));
}

function mapArrayToDeliveryUpdateResult(data: any) {
	const result: DeliveryUpdateResult = {
		id: data[0],
		status: data[1],
		attempts: data[2]
	}
	return result;
}