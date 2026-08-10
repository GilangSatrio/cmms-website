<?php

namespace Database\Seeders;

use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

class AdminUserSeeder extends Seeder
{
    /**
     * Seed the default Administrator account.
     *
     * IMPORTANT: Change the password immediately after first login.
     * The password is hashed with bcrypt at cost 12.
     */
    public function run(): void
    {
        User::firstOrCreate(
            ['email' => 'admin@cmms.local'],
            [
                'name'      => 'Administrator',
                'password'  => Hash::make('password', ['rounds' => 12]),
                'role'      => 'administrator',
                'is_active' => true,
            ]
        );

        $this->command->info('Default admin account created: admin@cmms.local / password');
        $this->command->warn('IMPORTANT: Change the default password immediately after first login.');
    }
}
