import pg from 'pg';

export type UserListResult = {
	id: string;
	email: string;
	name: string | null;
	role: ('admin' | 'member');
	created_at: Date;
}

export async function userList(client: pg.Client | pg.Pool | pg.PoolClient): Promise<UserListResult[]> {
	const sql = `
	SELECT id, email, name, role, created_at FROM users ORDER BY created_at
	
	`
	return client.query({ text: sql, rowMode: 'array' })
		.then(res => res.rows.map(row => mapArrayToUserListResult(row)));
}

function mapArrayToUserListResult(data: any) {
	const result: UserListResult = {
		id: data[0],
		email: data[1],
		name: data[2],
		role: data[3],
		created_at: new Date(data[4])
	}
	return result;
}