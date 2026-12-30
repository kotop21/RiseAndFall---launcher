// Command genicon embeds a Windows .ico file into a COFF amd64 .syso resource file
// with zero external dependencies (RT_ICON + RT_GROUP_ICON).
package main

import (
	"bytes"
	"encoding/binary"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"sort"
)

const (
	coffMachineAMD64  = 0x8664
	scnCntInitData    = 0x00000040
	scnMemRead        = 0x40000000
	symClassStatic    = 3
	relAMD64Addr32NB  = 0x0003
	rtIcon            = 3
	rtGroupIcon       = 14
	langNeutral       = 0x0409
	groupIconResource = 1
)

type icoDirEntry struct {
	Width       uint8
	Height      uint8
	ColorCount  uint8
	Reserved    uint8
	Planes      uint16
	BitCount    uint16
	BytesInRes  uint32
	ImageOffset uint32
}

type iconImage struct {
	id     uint16
	entry  icoDirEntry
	pixels []byte
}

func parseICO(data []byte) ([]iconImage, error) {
	if len(data) < 6 {
		return nil, fmt.Errorf("ico file too short")
	}
	reserved := binary.LittleEndian.Uint16(data[0:2])
	typ := binary.LittleEndian.Uint16(data[2:4])
	count := int(binary.LittleEndian.Uint16(data[4:6]))
	if reserved != 0 || typ != 1 || count == 0 {
		return nil, fmt.Errorf("invalid ico header: reserved=%d type=%d count=%d", reserved, typ, count)
	}
	if len(data) < 6+count*16 {
		return nil, fmt.Errorf("ico directory truncated")
	}

	images := make([]iconImage, 0, count)
	for i := 0; i < count; i++ {
		off := 6 + i*16
		entry := icoDirEntry{
			Width:       data[off],
			Height:      data[off+1],
			ColorCount:  data[off+2],
			Reserved:    data[off+3],
			Planes:      binary.LittleEndian.Uint16(data[off+4 : off+6]),
			BitCount:    binary.LittleEndian.Uint16(data[off+6 : off+8]),
			BytesInRes:  binary.LittleEndian.Uint32(data[off+8 : off+12]),
			ImageOffset: binary.LittleEndian.Uint32(data[off+12 : off+16]),
		}
		start := uint64(entry.ImageOffset)
		end := start + uint64(entry.BytesInRes)
		if end > uint64(len(data)) {
			return nil, fmt.Errorf("ico image %d out of bounds", i)
		}
		images = append(images, iconImage{
			id:     uint16(i + 1),
			entry:  entry,
			pixels: data[start:end],
		})
	}
	return images, nil
}

func buildGroupIcon(images []iconImage) []byte {
	var buf bytes.Buffer
	_ = binary.Write(&buf, binary.LittleEndian, uint16(0)) // idReserved
	_ = binary.Write(&buf, binary.LittleEndian, uint16(1)) // idType (icon)
	_ = binary.Write(&buf, binary.LittleEndian, uint16(len(images)))
	for _, img := range images {
		_ = buf.WriteByte(img.entry.Width)
		_ = buf.WriteByte(img.entry.Height)
		_ = buf.WriteByte(img.entry.ColorCount)
		_ = buf.WriteByte(0)
		_ = binary.Write(&buf, binary.LittleEndian, img.entry.Planes)
		_ = binary.Write(&buf, binary.LittleEndian, img.entry.BitCount)
		_ = binary.Write(&buf, binary.LittleEndian, img.entry.BytesInRes)
		_ = binary.Write(&buf, binary.LittleEndian, img.id)
	}
	return buf.Bytes()
}

type resItem struct {
	id   uint16
	data []byte
}

type resType struct {
	typ   uint16
	items []resItem
}

type coffReloc struct {
	virtualAddr uint32
	symbolIndex uint32
	typ         uint16
}

func buildRsrcSection(types []resType) ([]byte, []coffReloc) {
	sort.Slice(types, func(i, j int) bool { return types[i].typ < types[j].typ })
	for i := range types {
		sort.Slice(types[i].items, func(a, b int) bool { return types[i].items[a].id < types[i].items[b].id })
	}

	var sec bytes.Buffer
	var relocs []coffReloc

	// Helper to write IMAGE_RESOURCE_DIRECTORY (16 bytes)
	writeDir := func(numID uint16) {
		_ = binary.Write(&sec, binary.LittleEndian, uint32(0))     // Characteristics
		_ = binary.Write(&sec, binary.LittleEndian, uint32(0))     // TimeDateStamp
		_ = binary.Write(&sec, binary.LittleEndian, uint16(0))     // MajorVersion
		_ = binary.Write(&sec, binary.LittleEndian, uint16(0))     // MinorVersion
		_ = binary.Write(&sec, binary.LittleEndian, uint16(0))     // NumberOfNamedEntries
		_ = binary.Write(&sec, binary.LittleEndian, uint16(numID)) // NumberOfIdEntries
	}

	// Root dir
	writeDir(uint16(len(types)))
	rootEntryOffsets := make([]int, len(types))
	for i, rt := range types {
		_ = binary.Write(&sec, binary.LittleEndian, uint32(rt.typ))
		rootEntryOffsets[i] = sec.Len()
		_ = binary.Write(&sec, binary.LittleEndian, uint32(0)) // placeholder
	}

	// Name/ID dirs (one per type)
	itemEntryOffsets := make([][]int, len(types))
	for i, rt := range types {
		dirOff := uint32(sec.Len())
		binary.LittleEndian.PutUint32(sec.Bytes()[rootEntryOffsets[i]:], dirOff|0x80000000)

		writeDir(uint16(len(rt.items)))
		itemEntryOffsets[i] = make([]int, len(rt.items))
		for j, item := range rt.items {
			_ = binary.Write(&sec, binary.LittleEndian, uint32(item.id))
			itemEntryOffsets[i][j] = sec.Len()
			_ = binary.Write(&sec, binary.LittleEndian, uint32(0)) // placeholder
		}
	}

	// Language dirs (one per item)
	dataEntryOffsets := make([][]int, len(types))
	for i, rt := range types {
		dataEntryOffsets[i] = make([]int, len(rt.items))
		for j := range rt.items {
			dirOff := uint32(sec.Len())
			binary.LittleEndian.PutUint32(sec.Bytes()[itemEntryOffsets[i][j]:], dirOff|0x80000000)

			writeDir(1)
			_ = binary.Write(&sec, binary.LittleEndian, uint32(langNeutral))
			dataEntryOffsets[i][j] = sec.Len()
			_ = binary.Write(&sec, binary.LittleEndian, uint32(0)) // placeholder
		}
	}

	// IMAGE_RESOURCE_DATA_ENTRY (16 bytes each)
	dataRVAOffsets := make([][]int, len(types))
	for i, rt := range types {
		dataRVAOffsets[i] = make([]int, len(rt.items))
		for j, item := range rt.items {
			entryOff := uint32(sec.Len())
			binary.LittleEndian.PutUint32(sec.Bytes()[dataEntryOffsets[i][j]:], entryOff)

			dataRVAOffsets[i][j] = sec.Len()
			_ = binary.Write(&sec, binary.LittleEndian, uint32(0))                // OffsetToData (RVA placeholder)
			_ = binary.Write(&sec, binary.LittleEndian, uint32(len(item.data)))   // Size
			_ = binary.Write(&sec, binary.LittleEndian, uint32(0))                // CodePage
			_ = binary.Write(&sec, binary.LittleEndian, uint32(0))                // Reserved
		}
	}

	// Raw resource payloads (4-byte aligned)
	for i, rt := range types {
		for j, item := range rt.items {
			for sec.Len()%4 != 0 {
				_ = sec.WriteByte(0)
			}
			payloadOff := uint32(sec.Len())
			binary.LittleEndian.PutUint32(sec.Bytes()[dataRVAOffsets[i][j]:], payloadOff)
			relocs = append(relocs, coffReloc{
				virtualAddr: uint32(dataRVAOffsets[i][j]),
				symbolIndex: 0, // .rsrc section symbol
				typ:         relAMD64Addr32NB,
			})
			sec.Write(item.data)
		}
	}

	// Pad section to 4 bytes
	for sec.Len()%4 != 0 {
		_ = sec.WriteByte(0)
	}
	return sec.Bytes(), relocs
}

func buildCOFF(rsrcData []byte, relocs []coffReloc) []byte {
	const (
		fileHeaderSize = 20
		secHeaderSize  = 40
		relocSize      = 10
		symSize        = 18
	)

	dataOff := uint32(fileHeaderSize + secHeaderSize)
	relocOff := dataOff + uint32(len(rsrcData))
	symTableOff := relocOff + uint32(len(relocs))*relocSize

	var buf bytes.Buffer

	// IMAGE_FILE_HEADER
	_ = binary.Write(&buf, binary.LittleEndian, uint16(coffMachineAMD64))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(1))           // NumberOfSections
	_ = binary.Write(&buf, binary.LittleEndian, uint32(0))           // TimeDateStamp
	_ = binary.Write(&buf, binary.LittleEndian, symTableOff)         // PointerToSymbolTable
	_ = binary.Write(&buf, binary.LittleEndian, uint32(1))           // NumberOfSymbols
	_ = binary.Write(&buf, binary.LittleEndian, uint16(0))           // SizeOfOptionalHeader
	_ = binary.Write(&buf, binary.LittleEndian, uint16(0))           // Characteristics

	// IMAGE_SECTION_HEADER (.rsrc)
	var name [8]byte
	copy(name[:], ".rsrc")
	buf.Write(name[:])
	_ = binary.Write(&buf, binary.LittleEndian, uint32(0))                             // VirtualSize
	_ = binary.Write(&buf, binary.LittleEndian, uint32(0))                             // VirtualAddress
	_ = binary.Write(&buf, binary.LittleEndian, uint32(len(rsrcData)))                 // SizeOfRawData
	_ = binary.Write(&buf, binary.LittleEndian, dataOff)                               // PointerToRawData
	_ = binary.Write(&buf, binary.LittleEndian, relocOff)                              // PointerToRelocations
	_ = binary.Write(&buf, binary.LittleEndian, uint32(0))                             // PointerToLinenumbers
	_ = binary.Write(&buf, binary.LittleEndian, uint16(len(relocs)))                   // NumberOfRelocations
	_ = binary.Write(&buf, binary.LittleEndian, uint16(0))                             // NumberOfLinenumbers
	_ = binary.Write(&buf, binary.LittleEndian, uint32(scnCntInitData|scnMemRead))     // Characteristics

	// Section data
	buf.Write(rsrcData)

	// Relocations
	for _, rel := range relocs {
		_ = binary.Write(&buf, binary.LittleEndian, rel.virtualAddr)
		_ = binary.Write(&buf, binary.LittleEndian, rel.symbolIndex)
		_ = binary.Write(&buf, binary.LittleEndian, rel.typ)
	}

	// Symbol table (1 entry: .rsrc)
	var sym [symSize]byte
	copy(sym[0:8], ".rsrc")
	binary.LittleEndian.PutUint32(sym[8:12], 0)  // Value
	binary.LittleEndian.PutUint16(sym[12:14], 1) // SectionNumber (1-based)
	binary.LittleEndian.PutUint16(sym[14:16], 0) // Type
	sym[16] = symClassStatic
	sym[17] = 0 // NumberOfAuxSymbols
	buf.Write(sym[:])

	// Empty string table (size = 4)
	_ = binary.Write(&buf, binary.LittleEndian, uint32(4))

	return buf.Bytes()
}

func generateSyso(icoPath, outPath string) error {
	icoBytes, err := os.ReadFile(icoPath)
	if err != nil {
		return err
	}
	images, err := parseICO(icoBytes)
	if err != nil {
		return err
	}

	iconItems := make([]resItem, 0, len(images))
	for _, img := range images {
		iconItems = append(iconItems, resItem{id: img.id, data: img.pixels})
	}
	groupBytes := buildGroupIcon(images)

	rsrcData, relocs := buildRsrcSection([]resType{
		{typ: rtIcon, items: iconItems},
		{typ: rtGroupIcon, items: []resItem{{id: groupIconResource, data: groupBytes}}},
	})
	coffBytes := buildCOFF(rsrcData, relocs)

	if err := os.MkdirAll(filepath.Dir(outPath), 0o755); err != nil {
		return err
	}
	return os.WriteFile(outPath, coffBytes, 0o644)
}

func main() {
	icoPath := flag.String("ico", "", "Path to input .ico file")
	outPath := flag.String("out", "rsrc_windows_amd64.syso", "Path to output .syso file")
	flag.Parse()

	if *icoPath == "" {
		fmt.Fprintln(os.Stderr, "usage: genicon -ico <path.ico> -out <rsrc_windows_amd64.syso>")
		os.Exit(1)
	}
	if err := generateSyso(*icoPath, *outPath); err != nil {
		fmt.Fprintf(os.Stderr, "genicon failed: %v\n", err)
		os.Exit(1)
	}
}
