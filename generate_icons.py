#!/usr/bin/env python3
"""
Simple icon generator for the Website Blocker Chrome Extension.
Creates basic icons with the 🚫 emoji as text on a gradient background.

NOTE: Icons have already been generated for this extension.
This script is kept for reference or regeneration if needed.
"""

try:
    from PIL import Image, ImageDraw, ImageFont
    PIL_AVAILABLE = True
except ImportError:
    PIL_AVAILABLE = False
    print("PIL/Pillow not available. Install with: pip install Pillow")

import os

def create_icon(size, filename):
    """Create a simple icon with the blocking symbol."""
    if not PIL_AVAILABLE:
        print(f"Cannot create {filename} - PIL not available")
        return False
    
    # Create image with gradient background
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    
    # Create gradient background
    for y in range(size):
        # Purple to blue gradient
        r = int(102 + (118 - 102) * y / size)  # 102 to 118
        g = int(126 + (186 - 126) * y / size)  # 126 to 186
        b = int(234 + (162 - 234) * y / size)  # 234 to 162
        draw.rectangle([(0, y), (size, y+1)], fill=(r, g, b, 255))
    
    # Add white circle background for the emoji
    circle_size = int(size * 0.8)
    circle_x = (size - circle_size) // 2
    circle_y = (size - circle_size) // 2
    draw.ellipse([circle_x, circle_y, circle_x + circle_size, circle_y + circle_size], 
                 fill=(255, 255, 255, 220))
    
    # Try to add the blocking symbol text
    try:
        # Try to use a system font
        font_size = int(size * 0.5)
        try:
            # Try common system fonts
            font_paths = [
                '/System/Library/Fonts/Arial.ttf',  # macOS
                '/System/Library/Fonts/Helvetica.ttc',  # macOS
                'C:\\Windows\\Fonts\\arial.ttf',  # Windows
                '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',  # Linux
            ]
            font = None
            for font_path in font_paths:
                if os.path.exists(font_path):
                    font = ImageFont.truetype(font_path, font_size)
                    break
            
            if font is None:
                font = ImageFont.load_default()
        except:
            font = ImageFont.load_default()
        
        # Draw the blocking symbol
        text = "🚫"
        # Get text bounding box
        bbox = draw.textbbox((0, 0), text, font=font)
        text_width = bbox[2] - bbox[0]
        text_height = bbox[3] - bbox[1]
        
        # Center the text
        x = (size - text_width) // 2
        y = (size - text_height) // 2 - bbox[1]
        
        draw.text((x, y), text, fill=(220, 53, 69, 255), font=font)
        
    except Exception as e:
        print(f"Could not add emoji text: {e}")
        # Fallback: draw a simple X
        line_width = max(2, size // 16)
        margin = size // 4
        draw.line([(margin, margin), (size - margin, size - margin)], 
                 fill=(220, 53, 69, 255), width=line_width)
        draw.line([(size - margin, margin), (margin, size - margin)], 
                 fill=(220, 53, 69, 255), width=line_width)
    
    # Save the image
    img.save(filename, 'PNG')
    print(f"Created {filename} ({size}x{size})")
    return True

def main():
    """Generate all required icon sizes."""
    print("🎯 Icons have already been generated for this extension!")
    print("Located in: icons/icon16.png, icon32.png, icon48.png, icon128.png")
    print("\nIf you need to regenerate them, continuing...")
    
    if not PIL_AVAILABLE:
        print("\n⚠️  PIL/Pillow is required to generate icons.")
        print("Install it with: pip install Pillow")
        print("\nAlternatively, you can:")
        print("1. Use any image editor to create 16x16, 32x32, 48x48, and 128x128 PNG icons")
        print("2. Save them in the 'icons/' directory with names: icon16.png, icon32.png, icon48.png, icon128.png")
        print("3. Use a 🚫 symbol or similar blocking icon design")
        return
    
    # Create icons directory if it doesn't exist
    os.makedirs('icons', exist_ok=True)
    
    # Generate all required icon sizes
    sizes = [16, 32, 48, 128]
    success_count = 0
    
    for size in sizes:
        filename = f'icons/icon{size}.png'
        if create_icon(size, filename):
            success_count += 1
    
    print(f"\n✅ Successfully generated {success_count}/{len(sizes)} icons!")
    
    if success_count == len(sizes):
        print("🎉 All icons created! Your extension is ready to install.")
    else:
        print("⚠️  Some icons could not be created. The extension will still work,")
        print("   but you may want to add custom icons manually.")

if __name__ == '__main__':
    main() 