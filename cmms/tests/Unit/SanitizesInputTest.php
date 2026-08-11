<?php

namespace Tests\Unit;

use App\Http\Controllers\Concerns\SanitizesInput;
use PHPUnit\Framework\TestCase;

class SanitizesInputTest extends TestCase
{
    protected function getController(): object
    {
        return new class {
            use SanitizesInput;

            public function sanitize(array $data, array $fields): array
            {
                return $this->sanitizeTextFields($data, $fields);
            }
        };
    }

    public function test_sanitizes_flat_string_fields(): void
    {
        $controller = $this->getController();
        $data = [
            'name' => '  Alice <b>Smith</b>  ',
            'email' => '  alice@example.com  ',
        ];

        $result = $controller->sanitize($data, ['name', 'email']);

        $this->assertSame('Alice Smith', $result['name']);
        $this->assertSame('alice@example.com', $result['email']);
    }

    public function test_sanitizes_nested_wildcard_fields(): void
    {
        $controller = $this->getController();
        $data = [
            'checklist_items' => [
                ['description' => '  <b>First</b> item  '],
                ['description' => '  Second item  '],
            ],
        ];

        $result = $controller->sanitize($data, ['checklist_items.*.description']);

        $this->assertSame('First item', $result['checklist_items'][0]['description']);
        $this->assertSame('Second item', $result['checklist_items'][1]['description']);
    }
}
