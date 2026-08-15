import pg from 'pg';

export type ChannelUpdateData = {
	name: string;
	kind: string;
	urlEncrypted: string;
	urlPreview: string;
	events: string[];
	minFailures: number;
	enabled: boolean;
}

export type ChannelUpdateParams = {
	id: string;
}

export type ChannelUpdateResult = {
	id: string;
	website_id: string;
	name: string;
	kind: string;
	url_preview: string;
	events: string[];
	min_failures: number;
	enabled: boolean;
	created_at: Date;
}

export async function channelUpdate(client: pg.Client | pg.Pool | pg.PoolClient, data: ChannelUpdateData, params: ChannelUpdateParams): Promise<ChannelUpdateResult> {
	const sql = `
	UPDATE notification_channels
	SET name = $1, kind = $2, url_encrypted = $3, url_preview = $4,
	    events = $5, min_failures = $6, enabled = $7, updated_at = now()
	WHERE id = $8
	RETURNING id, website_id, name, kind, url_preview, events, min_failures, enabled, created_at
	
	`
	return client.query({ text: sql, rowMode: 'array', values: [data.name, data.kind, data.urlEncrypted, data.urlPreview, [...data.events], data.minFailures, data.enabled, params.id] })
		.then(res => mapArrayToChannelUpdateResult(res.rows[0]));
}

function mapArrayToChannelUpdateResult(data: any) {
	const result: ChannelUpdateResult = {
		id: data[0],
		website_id: data[1],
		name: data[2],
		kind: data[3],
		url_preview: data[4],
		events: data[5],
		min_failures: data[6],
		enabled: data[7] != null ? Boolean(data[7]) : data[7],
		created_at: new Date(data[8])
	}
	return result;
}